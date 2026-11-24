import { Injectable } from '@nestjs/common';
import {
  NivelObrig,
  Papel,
  Prisma,
  StatusComunicado,
  StatusItemAgenda,
  StatusSolicitacao,
} from '@prisma/client';

import { ComunicadoPolicyService } from './comunicado-policy.service';
import { ComunicadoStateService } from './comunicado-state.service';
import {
  AtualizarComunicadoDto,
  CriarComunicadoDto,
} from './dto/comunicado.dto';
import { ListarComunicadosDto } from './dto/listar-comunicados.dto';
import { PublicarComunicadoDto } from './dto/publicar.dto';
import { SegmentoDto } from './dto/segmento.dto';
import { SegmentacaoService, Segmento } from './segmentacao.service';
import { ComunicadoDetalhado, ComunicadoResumido } from './tipos';
import { FanOutService } from '../agenda/fan-out.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { AnosLetivosService } from '../anos-letivos/anos-letivos.service';
import type { UsuarioAutenticado } from '../auth/tipos';
import {
  AnexoInvalido,
  ComunicadoNaoEncontrado,
  JanelaInvalida,
  SegmentoVazio,
  TransicaoInvalida,
} from '../comum/erros/erros-de-dominio';
import { paginar, RespostaPaginada } from '../comum/paginacao/resposta-paginada';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';
import { ConflitoService } from '../conflitos/conflito.service';
import { NotificacoesService } from '../notificacoes/notificacoes.service';
import { ALVOS } from '../notificacoes/tipos';
import {
  diferencasDaEdicao,
  EstadoDoComunicado,
  eventoMudou,
} from './edicao-auditada';

const SELECAO_DE_SEGMENTOS = {
  select: {
    id: true,
    cursoId: true,
    serie: true,
    turno: true,
    curso: { select: { id: true, nome: true, sigla: true } },
  },
} as const;

/** Teto de anexos por comunicado. Decidido em 05/10/2026 (§5.5.1). */
const MAXIMO_DE_ANEXOS = 10;

const AUTOR = { select: { id: true, nome: true, email: true } } as const;

const CAMPOS_BASE = {
  id: true,
  titulo: true,
  nivel: true,
  status: true,
  anoLetivo: true,
  inicioExibicao: true,
  fimExibicao: true,
  inicioEvento: true,
  fimEvento: true,
  local: true,
  publicadoEm: true,
  criadoEm: true,
  atualizadoEm: true,
} satisfies Prisma.ComunicadoSelect;

@Injectable()
export class ComunicadosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly segmentacao: SegmentacaoService,
    private readonly estados: ComunicadoStateService,
    private readonly politica: ComunicadoPolicyService,
    private readonly anosLetivos: AnosLetivosService,
    private readonly fanOut: FanOutService,
    private readonly conflitos: ConflitoService,
    private readonly notificacoes: NotificacoesService,
    private readonly auditoria: AuditoriaService,
    private readonly relogio: RelogioService,
  ) {}

  /** `GET /comunicados` — escopo por papel (§5.4). */
  async listar(
    filtros: ListarComunicadosDto,
    usuario: UsuarioAutenticado,
  ): Promise<RespostaPaginada<ComunicadoResumido>> {
    const where = await this.montarFiltro(filtros, usuario);

    const [registros, total] = await this.prisma.$transaction([
      this.prisma.comunicado.findMany({
        where,
        select: {
          ...CAMPOS_BASE,
          autor: AUTOR,
          segmentos: SELECAO_DE_SEGMENTOS,
          _count: { select: { anexos: true } },
        },
        orderBy: { [filtros.ordenarPor]: filtros.ordem },
        skip: filtros.pular,
        take: filtros.limite,
      }),
      this.prisma.comunicado.count({ where }),
    ]);

    const dados: ComunicadoResumido[] = registros.map(
      ({ _count, ...comunicado }) => ({
        ...comunicado,
        totalDeAnexos: _count.anexos,
      }),
    );

    return paginar(dados, total, filtros.page, filtros.limite);
  }

  /**
   * Os comunicados do mural do aluno que ele ainda não abriu, do mais recente
   * para o mais antigo. É o "não lidos" do painel (§5.11).
   *
   * Parte do mural, e não de `ItemAgenda`: comunicado que o aluno nunca abriu
   * só tem item se for obrigatório. "Não lido" é o que está no mural e não
   * tem item com `lidoEm`.
   */
  async naoLidos(
    aluno: UsuarioAutenticado,
    limite: number,
  ): Promise<{ total: number; dados: ComunicadoResumido[] }> {
    const where: Prisma.ComunicadoWhereInput = {
      ...(await this.restringirParaAluno({ deletadoEm: null }, aluno.id)),
      itensAgenda: { none: { alunoId: aluno.id, lidoEm: { not: null } } },
    };

    const [registros, total] = await this.prisma.$transaction([
      this.prisma.comunicado.findMany({
        where,
        select: {
          ...CAMPOS_BASE,
          autor: AUTOR,
          segmentos: SELECAO_DE_SEGMENTOS,
          _count: { select: { anexos: true } },
        },
        orderBy: { publicadoEm: 'desc' },
        take: limite,
      }),
      this.prisma.comunicado.count({ where }),
    ]);

    return {
      total,
      dados: registros.map(({ _count, ...comunicado }) => ({
        ...comunicado,
        totalDeAnexos: _count.anexos,
      })),
    };
  }

  async buscar(
    id: string,
    usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    const comunicado = await this.prisma.comunicado.findFirst({
      where: { id, deletadoEm: null },
      select: {
        ...CAMPOS_BASE,
        corpo: true,
        autorId: true,
        autor: AUTOR,
        segmentos: SELECAO_DE_SEGMENTOS,
        anexos: {
          select: {
            id: true,
            url: true,
            nomeArquivo: true,
            mimeType: true,
            tamanhoBytes: true,
            ordem: true,
          },
          orderBy: { ordem: 'asc' },
        },
      },
    });

    if (comunicado === null) {
      throw new ComunicadoNaoEncontrado();
    }

    await this.politica.garantirPodeVer(comunicado, usuario);

    const { autorId: _autorId, ...resposta } = comunicado;
    return resposta;
  }

  /** `POST /comunicados` — nasce em RASCUNHO (§5.4). */
  async criar(
    dto: CriarComunicadoDto,
    usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    const anoLetivo = await this.anosLetivos.anoCorrente();
    const segmentos = this.paraSegmentos(dto.segmentos);

    this.validarJanelas(dto);
    await this.validarAlcance(segmentos, anoLetivo);
    await this.validarAnexos(dto.anexosIds);

    const criado = await this.prisma.comunicado.create({
      data: {
        titulo: dto.titulo,
        corpo: dto.corpo,
        autorId: usuario.id,
        nivel: dto.nivel,
        status: StatusComunicado.RASCUNHO,
        anoLetivo,
        inicioExibicao: dto.inicioExibicao,
        fimExibicao: dto.fimExibicao,
        inicioEvento: dto.inicioEvento,
        fimEvento: dto.fimEvento,
        local: dto.local,
        segmentos: { create: segmentos },
        anexos:
          dto.anexosIds.length > 0
            ? { connect: dto.anexosIds.map((anexoId) => ({ id: anexoId })) }
            : undefined,
      },
      select: { id: true },
    });

    return this.buscar(criado.id, usuario);
  }

  /**
   * `PATCH /comunicados/:id`.
   *
   * Editável em RASCUNHO, REJEITADO e PUBLICADO (§5.4). Em AUTORIZADO o PATCH é
   * aceito e devolve o comunicado para RASCUNHO, invalidando a autorização
   * (§5.6) — é o que impede aprovar um texto e publicar outro.
   *
   * Em PUBLICADO, a edição passa pela mesma detecção de conflito da publicação
   * e pode responder `409 CONFLITO_DE_AGENDA` (§6.3). Só as sobreposições
   * novas pedem confirmação; as que já têm conflito em aberto são reavaliadas.
   */
  async atualizar(
    id: string,
    dto: AtualizarComunicadoDto,
    usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    const atual = await this.carregarParaEscrita(id);

    this.politica.garantirPodeEditar(atual, usuario);
    this.estados.garantirEditavel(atual.status);

    const janelas = {
      nivel: dto.nivel ?? atual.nivel,
      inicioExibicao: dto.inicioExibicao ?? atual.inicioExibicao,
      fimExibicao: dto.fimExibicao ?? atual.fimExibicao,
      inicioEvento:
        dto.inicioEvento === undefined ? atual.inicioEvento : dto.inicioEvento,
      fimEvento: dto.fimEvento === undefined ? atual.fimEvento : dto.fimEvento,
    };
    this.validarJanelas(janelas);

    const segmentos =
      dto.segmentos === undefined ? null : this.paraSegmentos(dto.segmentos);

    if (segmentos !== null) {
      await this.validarAlcance(segmentos, atual.anoLetivo);
    }

    if (dto.anexosIds !== undefined) {
      await this.validarAnexos(dto.anexosIds, id);
    }

    const status = this.estados.statusDepoisDeEditar(atual.status);

    const estadoAntes: EstadoDoComunicado = {
      titulo: atual.titulo,
      corpo: atual.corpo,
      nivel: atual.nivel,
      inicioExibicao: atual.inicioExibicao,
      fimExibicao: atual.fimExibicao,
      inicioEvento: atual.inicioEvento,
      fimEvento: atual.fimEvento,
      local: atual.local,
      segmentos: atual.segmentos,
      anexosIds: atual.anexos.map((anexo) => anexo.id),
    };
    const estadoDepois: EstadoDoComunicado = {
      ...janelas,
      titulo: dto.titulo ?? atual.titulo,
      corpo: dto.corpo ?? atual.corpo,
      local: dto.local === undefined ? atual.local : dto.local,
      segmentos: segmentos ?? atual.segmentos,
      anexosIds: dto.anexosIds ?? estadoAntes.anexosIds,
    };

    // Mudar data, horário ou local de um evento que ainda vai acontecer avisa
    // quem o tem na agenda (decidido em 24/11/2026, §5.10.1).
    const avisarAlteracao =
      atual.status === StatusComunicado.PUBLICADO &&
      status === StatusComunicado.PUBLICADO &&
      eventoMudou(estadoAntes, estadoDepois) &&
      this.eventoAindaNaoTerminou(atual.fimEvento, estadoDepois.fimEvento);

    // Editar um publicado re-sincroniza a agenda (§5.4). O público-alvo é
    // resolvido fora da transação, como no passo 2 da §6.2.
    const publicoAlvo =
      status === StatusComunicado.PUBLICADO
        ? await this.segmentacao.resolverPublicoAlvo(
            segmentos ?? atual.segmentos,
            atual.anoLetivo,
          )
        : null;

    const conflitosConfirmados =
      status === StatusComunicado.PUBLICADO
        ? await this.conflitos.exigirConfirmacao(
            {
              id,
              anoLetivo: atual.anoLetivo,
              inicioEvento: janelas.inicioEvento,
              fimEvento: janelas.fimEvento,
              segmentos: segmentos ?? atual.segmentos,
            },
            dto.confirmarConflitos ?? [],
          )
        : null;

    await this.prisma.$transaction(async (tx) => {
      // Quem tinha o evento na agenda antes da edição: é a esses que a
      // mudança de horário interessa. Quem entra agora recebe o aviso de
      // obrigatório novo, já com o horário certo.
      const naAgendaAntes = avisarAlteracao
        ? await this.alunosComEventoNaAgenda(id, tx)
        : [];

      if (segmentos !== null) {
        // Segmentação é substituição completa, não merge.
        await tx.segmentoAlvo.deleteMany({ where: { comunicadoId: id } });
        await tx.segmentoAlvo.createMany({
          data: segmentos.map((segmento) => ({ ...segmento, comunicadoId: id })),
        });
      }

      await tx.comunicado.update({
        where: { id },
        data: {
          titulo: dto.titulo,
          corpo: dto.corpo,
          nivel: dto.nivel,
          inicioExibicao: dto.inicioExibicao,
          fimExibicao: dto.fimExibicao,
          inicioEvento: dto.inicioEvento,
          fimEvento: dto.fimEvento,
          local: dto.local,
          status,
          ...(dto.anexosIds === undefined
            ? {}
            : { anexos: { set: dto.anexosIds.map((a) => ({ id: a })) } }),
        },
      });

      if (publicoAlvo !== null) {
        await this.fanOut.sincronizar(
          {
            id,
            nivel: estadoDepois.nivel,
            titulo: estadoDepois.titulo,
            fimEvento: estadoDepois.fimEvento,
          },
          publicoAlvo,
          tx,
        );
      }

      if (conflitosConfirmados !== null) {
        await this.conflitos.registrar(id, conflitosConfirmados, usuario.id, tx);
        // Depois do registro: resolve o que a edição desfez e atualiza o
        // alcance do que continua valendo (§6.3).
        await this.conflitos.reavaliar(id, usuario.id, tx);
      }

      if (avisarAlteracao) {
        const naAgendaDepois = new Set(await this.alunosComEventoNaAgenda(id, tx));

        await this.notificacoes.notificar(
          naAgendaAntes.filter((alunoId) => naAgendaDepois.has(alunoId)),
          {
            tipo: 'EVENTO_ALTERADO',
            titulo: 'Evento alterado',
            mensagem: `"${estadoDepois.titulo}" mudou de data, horário ou local. Confira na agenda.`,
            ...ALVOS.comunicado(id),
          },
          tx,
        );
      }

      // Editar o que já está publicado mexe na agenda de alunos: vai para o
      // log, só com o que mudou (decidido em 24/11/2026, §5.11.1).
      if (atual.status === StatusComunicado.PUBLICADO) {
        const diferencas = diferencasDaEdicao(estadoAntes, estadoDepois);

        if (diferencas !== null) {
          await this.auditoria.registrar(
            {
              acao: 'COMUNICADO_EDITADO',
              entidade: 'Comunicado',
              entidadeId: id,
              atorId: usuario.id,
              antes: diferencas.antes,
              depois: diferencas.depois,
            },
            tx,
          );
        }
      }
    });

    return this.buscar(id, usuario);
  }

  /**
   * `POST /comunicados/:id/publicar` — o fluxo da §6.2.
   *
   * O passo 4c inteiro roda em uma transação: status, agenda, conflitos, as
   * notificações e o `LogAuditoria`.
   */
  async publicar(
    id: string,
    dto: PublicarComunicadoDto,
    usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    const atual = await this.carregarParaEscrita(id);

    // Passo 1: permissão do papel e transição de status.
    this.politica.garantirPodeEditar(atual, usuario);
    this.politica.garantirPodePublicar(atual, usuario);
    this.estados.garantirTransicao(atual.status, StatusComunicado.PUBLICADO);

    // Passo 2: público-alvo, fora da transação.
    const publicoAlvo = await this.segmentacao.resolverPublicoAlvo(
      atual.segmentos,
      atual.anoLetivo,
    );

    // Passos 3 e 4: sem conflito, segue; com conflito, só segue se
    // `confirmarConflitos` cobrir todos — senão, 409.
    const conflitosConfirmados = await this.conflitos.exigirConfirmacao(
      { id, ...atual },
      dto.confirmarConflitos,
    );

    const agora = this.relogio.agora();

    await this.prisma.$transaction(async (tx) => {
      await tx.comunicado.update({
        where: { id },
        data: { status: StatusComunicado.PUBLICADO, publicadoEm: agora },
      });

      // O fan-out também avisa `COMUNICADO_OBRIGATORIO` a quem ganhou o item
      // (§5.10.1) — é o mesmo aviso de quem entra depois, num lugar só.
      await this.fanOut.sincronizar(
        {
          id,
          nivel: atual.nivel,
          titulo: atual.titulo,
          fimEvento: atual.fimEvento,
        },
        publicoAlvo,
        tx,
      );
      await this.conflitos.registrar(id, conflitosConfirmados, usuario.id, tx);

      await this.auditoria.registrar(
        {
          acao: 'COMUNICADO_PUBLICADO',
          entidade: 'Comunicado',
          entidadeId: id,
          atorId: usuario.id,
          antes: { status: atual.status },
          depois: {
            status: StatusComunicado.PUBLICADO,
            nivel: atual.nivel,
            alcance: publicoAlvo.length,
            // Publicação forçada: os conflitos que o autor confirmou.
            conflitosConfirmados: conflitosConfirmados.map(
              (conflito) => conflito.comunicadoId,
            ),
          },
        },
        tx,
      );
    });

    return this.buscar(id, usuario);
  }

  /** `POST /comunicados/:id/despublicar` — volta a RASCUNHO e limpa agendas. */
  async despublicar(
    id: string,
    usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    const atual = await this.carregarParaEscrita(id);

    this.politica.garantirPodeEditar(atual, usuario);

    // O mapa de transições também permite AUTORIZADO → RASCUNHO, que é o
    // caminho do PATCH. Despublicar só faz sentido a partir de PUBLICADO.
    if (atual.status !== StatusComunicado.PUBLICADO) {
      throw new TransicaoInvalida(
        'Só um comunicado publicado pode ser despublicado.',
        { status: atual.status },
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.comunicado.update({
        where: { id },
        // `publicadoEm` volta a ser nulo: um rascunho não tem data de
        // publicação, e a republicação grava a nova.
        data: { status: StatusComunicado.RASCUNHO, publicadoEm: null },
      });

      // Antes de limpar: depois não há mais de quem era a agenda.
      await this.avisarCancelamento(id, atual, tx);
      await this.fanOut.limpar(id, tx);
      await this.conflitos.reavaliar(id, usuario.id, tx);
      await this.auditarMudancaDeStatus(
        'COMUNICADO_DESPUBLICADO',
        id,
        usuario.id,
        atual.status,
        StatusComunicado.RASCUNHO,
        tx,
      );
    });

    return this.buscar(id, usuario);
  }

  /**
   * `POST /comunicados/:id/arquivar` — encerra antecipadamente.
   *
   * Ao contrário de despublicar, mantém o histórico da agenda (§5.4): o que já
   * aconteceu continua valendo para relatório e auditoria. Os conflitos
   * pendentes dele se resolvem: arquivado não disputa mais horário (§6.3).
   */
  async arquivar(
    id: string,
    usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    const atual = await this.carregarParaEscrita(id);

    this.politica.garantirPodeEditar(atual, usuario);
    this.estados.garantirTransicao(atual.status, StatusComunicado.ARQUIVADO);

    await this.prisma.$transaction(async (tx) => {
      await tx.comunicado.update({
        where: { id },
        data: { status: StatusComunicado.ARQUIVADO },
      });

      // Arquivar antes do evento é cancelá-lo (decidido em 24/11/2026,
      // §5.8.3): os itens ficam como histórico, mas o aluno é avisado.
      await this.avisarCancelamento(id, atual, tx);
      await this.conflitos.reavaliar(id, usuario.id, tx);
      await this.auditarMudancaDeStatus(
        'COMUNICADO_ARQUIVADO',
        id,
        usuario.id,
        atual.status,
        StatusComunicado.ARQUIVADO,
        tx,
      );
    });

    return this.buscar(id, usuario);
  }

  /**
   * `DELETE /comunicados/:id` — soft delete.
   *
   * Estando publicado, também sai das agendas e resolve os conflitos abertos
   * (§5.4). Estando na fila do Super Admin, a solicitação é cancelada: não
   * faz sentido revisar o que não existe mais.
   */
  async excluir(id: string, usuario: UsuarioAutenticado): Promise<void> {
    const atual = await this.carregarParaEscrita(id);

    this.politica.garantirPodeEditar(atual, usuario);

    await this.prisma.$transaction(async (tx) => {
      await tx.comunicado.update({
        where: { id },
        data: { deletadoEm: this.relogio.agora() },
      });

      if (atual.status === StatusComunicado.PUBLICADO) {
        await this.avisarCancelamento(id, atual, tx);
        await this.fanOut.limpar(id, tx);
      }

      await this.conflitos.reavaliar(id, usuario.id, tx);

      await tx.solicitacaoAutorizacao.updateMany({
        where: { comunicadoId: id, status: StatusSolicitacao.PENDENTE },
        data: { status: StatusSolicitacao.CANCELADA },
      });

      await this.auditoria.registrar(
        {
          acao: 'COMUNICADO_EXCLUIDO',
          entidade: 'Comunicado',
          entidadeId: id,
          atorId: usuario.id,
          antes: { status: atual.status, titulo: atual.titulo },
        },
        tx,
      );
    });
  }

  /** `POST /comunicados/:id/duplicar` — novo rascunho a partir de um existente. */
  async duplicar(
    id: string,
    usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    const original = await this.prisma.comunicado.findFirst({
      where: { id, deletadoEm: null },
      select: {
        titulo: true,
        corpo: true,
        nivel: true,
        inicioExibicao: true,
        fimExibicao: true,
        inicioEvento: true,
        fimEvento: true,
        local: true,
        segmentos: { select: { cursoId: true, serie: true, turno: true } },
      },
    });

    if (original === null) {
      throw new ComunicadoNaoEncontrado();
    }

    // A cópia é do usuário que duplicou, não do autor original, e sempre no ano
    // letivo corrente — duplicar um comunicado de 2026 em 2027 dá um de 2027.
    const anoLetivo = await this.anosLetivos.anoCorrente();

    const copia = await this.prisma.comunicado.create({
      data: {
        ...original,
        titulo: `${original.titulo} (cópia)`,
        autorId: usuario.id,
        status: StatusComunicado.RASCUNHO,
        anoLetivo,
        segmentos: { create: original.segmentos },
      },
      select: { id: true },
    });

    return this.buscar(copia.id, usuario);
  }

  private async auditarMudancaDeStatus(
    acao: 'COMUNICADO_DESPUBLICADO' | 'COMUNICADO_ARQUIVADO',
    id: string,
    atorId: string,
    de: StatusComunicado,
    para: StatusComunicado,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.auditoria.registrar(
      {
        acao,
        entidade: 'Comunicado',
        entidadeId: id,
        atorId,
        antes: { status: de },
        depois: { status: para },
      },
      tx,
    );
  }

  private async carregarParaEscrita(id: string): Promise<{
    titulo: string;
    corpo: string;
    autorId: string;
    status: StatusComunicado;
    nivel: NivelObrig;
    anoLetivo: number;
    inicioExibicao: Date;
    fimExibicao: Date;
    inicioEvento: Date | null;
    fimEvento: Date | null;
    local: string | null;
    segmentos: Segmento[];
    anexos: { id: string }[];
  }> {
    const comunicado = await this.prisma.comunicado.findFirst({
      where: { id, deletadoEm: null },
      select: {
        titulo: true,
        corpo: true,
        autorId: true,
        status: true,
        nivel: true,
        anoLetivo: true,
        inicioExibicao: true,
        fimExibicao: true,
        inicioEvento: true,
        fimEvento: true,
        local: true,
        segmentos: { select: { cursoId: true, serie: true, turno: true } },
        anexos: { select: { id: true } },
      },
    });

    if (comunicado === null) {
      throw new ComunicadoNaoEncontrado();
    }

    return comunicado;
  }

  /**
   * Quem tem o evento na agenda e vai: item na agenda (§5.8.1) e `CONFIRMADO`.
   * É quem se importa com o evento mudar ou ser cancelado.
   */
  private async alunosComEventoNaAgenda(
    comunicadoId: string,
    tx: Prisma.TransactionClient,
  ): Promise<string[]> {
    const itens = await tx.itemAgenda.findMany({
      where: {
        comunicadoId,
        status: StatusItemAgenda.CONFIRMADO,
        OR: [{ automatico: true }, { marcadoEm: { not: null } }],
      },
      select: { alunoId: true },
    });

    return itens.map((item) => item.alunoId);
  }

  /**
   * `EVENTO_CANCELADO` (decidido em 24/11/2026, §5.10.1): o comunicado
   * publicado sai do ar — arquivado, despublicado ou excluído — antes de o
   * evento começar. Chamar antes de limpar a agenda.
   */
  private async avisarCancelamento(
    comunicadoId: string,
    comunicado: {
      titulo: string;
      status: StatusComunicado;
      inicioEvento: Date | null;
    },
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    if (
      comunicado.status !== StatusComunicado.PUBLICADO ||
      comunicado.inicioEvento === null ||
      comunicado.inicioEvento <= this.relogio.agora()
    ) {
      return;
    }

    await this.notificacoes.notificar(
      await this.alunosComEventoNaAgenda(comunicadoId, tx),
      {
        tipo: 'EVENTO_CANCELADO',
        titulo: 'Evento cancelado',
        mensagem: `"${comunicado.titulo}" foi cancelado e não vai mais acontecer.`,
        ...ALVOS.agendaDoComunicado(comunicadoId),
      },
      tx,
    );
  }

  /** O evento — antes ou depois da edição — ainda vai acontecer ou está acontecendo? */
  private eventoAindaNaoTerminou(
    fimAntes: Date | null,
    fimDepois: Date | null,
  ): boolean {
    const agora = this.relogio.agora();
    return [fimAntes, fimDepois].some((fim) => fim !== null && fim > agora);
  }

  /** As validações 1 a 4 da §5.4.1. */
  private validarJanelas(dados: {
    nivel: NivelObrig;
    inicioExibicao: Date;
    fimExibicao: Date;
    inicioEvento: Date | null;
    fimEvento: Date | null;
  }): void {
    if (dados.fimExibicao <= dados.inicioExibicao) {
      throw new JanelaInvalida(
        'O fim da exibição precisa ser depois do início.',
        { campo: 'fimExibicao' },
      );
    }

    if (dados.nivel === NivelObrig.OBRIGATORIO && dados.inicioEvento === null) {
      throw new JanelaInvalida(
        'Comunicado obrigatório precisa ter data de evento.',
        { campo: 'inicioEvento' },
      );
    }

    if (dados.inicioEvento === null) {
      if (dados.fimEvento !== null) {
        throw new JanelaInvalida(
          'Informe o início do evento antes do fim.',
          { campo: 'inicioEvento' },
        );
      }
      return;
    }

    if (dados.fimEvento === null || dados.fimEvento <= dados.inicioEvento) {
      throw new JanelaInvalida(
        'O fim do evento precisa ser depois do início.',
        { campo: 'fimEvento' },
      );
    }

    // Validação 3: evento contido na janela de exibição. Sem isso o aluno tem
    // algo na agenda que não consegue abrir.
    if (
      dados.inicioEvento < dados.inicioExibicao ||
      dados.fimEvento > dados.fimExibicao
    ) {
      throw new JanelaInvalida(
        'O evento precisa acontecer dentro da janela de exibição.',
        {
          exibicao: { de: dados.inicioExibicao, ate: dados.fimExibicao },
          evento: { de: dados.inicioEvento, ate: dados.fimEvento },
        },
      );
    }
  }

  /** Validação 5 da §5.4.1: a segmentação precisa atingir alguém. */
  private async validarAlcance(
    segmentos: Segmento[],
    anoLetivo: number,
  ): Promise<void> {
    const alcance = await this.segmentacao.contarAlcance(segmentos, anoLetivo);

    if (alcance === 0) {
      throw new SegmentoVazio(
        `A segmentação escolhida não atinge nenhum aluno matriculado em ${String(anoLetivo)}.`,
        { anoLetivo },
      );
    }
  }

  /** Anexo precisa existir e não estar preso a outro comunicado. */
  private async validarAnexos(
    anexosIds: string[],
    comunicadoId?: string,
  ): Promise<void> {
    if (anexosIds.length === 0) {
      return;
    }

    if (anexosIds.length > MAXIMO_DE_ANEXOS) {
      throw new AnexoInvalido(
        `Um comunicado aceita no máximo ${String(MAXIMO_DE_ANEXOS)} anexos.`,
        { maximo: MAXIMO_DE_ANEXOS, enviados: anexosIds.length },
      );
    }

    const anexos = await this.prisma.anexo.findMany({
      where: { id: { in: anexosIds } },
      select: { id: true, comunicadoId: true },
    });

    const encontrados = new Set(anexos.map((anexo) => anexo.id));
    const faltando = anexosIds.filter((id) => !encontrados.has(id));

    if (faltando.length > 0) {
      throw new AnexoInvalido('Anexo inexistente.', { anexosIds: faltando });
    }

    const deOutro = anexos.filter(
      (anexo) =>
        anexo.comunicadoId !== null && anexo.comunicadoId !== comunicadoId,
    );

    if (deOutro.length > 0) {
      throw new AnexoInvalido('Anexo já vinculado a outro comunicado.', {
        anexosIds: deOutro.map((anexo) => anexo.id),
      });
    }
  }

  private paraSegmentos(dtos: SegmentoDto[]): Segmento[] {
    return dtos.map((dto) => ({
      cursoId: dto.cursoId ?? null,
      serie: dto.serie ?? null,
      turno: dto.turno ?? null,
    }));
  }

  private async montarFiltro(
    filtros: ListarComunicadosDto,
    usuario: UsuarioAutenticado,
  ): Promise<Prisma.ComunicadoWhereInput> {
    const where: Prisma.ComunicadoWhereInput = { deletadoEm: null };

    if (filtros.status !== undefined) where.status = filtros.status;
    if (filtros.nivel !== undefined) where.nivel = filtros.nivel;
    if (filtros.autorId !== undefined) where.autorId = filtros.autorId;
    if (filtros.anoLetivo !== undefined) where.anoLetivo = filtros.anoLetivo;

    if (filtros.busca !== undefined && filtros.busca.length > 0) {
      const contem = {
        contains: filtros.busca,
        mode: Prisma.QueryMode.insensitive,
      };
      where.OR = [{ titulo: contem }, { corpo: contem }];
    }

    // Sobreposição com [de, ate], sobre a janela de exibição.
    if (filtros.ate !== undefined) where.inicioExibicao = { lte: filtros.ate };
    if (filtros.de !== undefined) where.fimExibicao = { gte: filtros.de };

    const porSegmento = this.filtroDeSegmento(filtros);
    if (porSegmento !== null) {
      where.segmentos = { some: porSegmento };
    }

    if (usuario.papel === Papel.ALUNO) {
      return this.restringirParaAluno(where, usuario.id);
    }

    return where;
  }

  /**
   * Filtros de curso, série e turno sobre a segmentação do comunicado.
   * `null` no segmento significa "todos", então ele também casa com o filtro.
   */
  private filtroDeSegmento(
    filtros: ListarComunicadosDto,
  ): Prisma.SegmentoAlvoWhereInput | null {
    const clausulas: Prisma.SegmentoAlvoWhereInput[] = [];

    if (filtros.cursoId !== undefined) {
      clausulas.push({ OR: [{ cursoId: null }, { cursoId: filtros.cursoId }] });
    }
    if (filtros.serie !== undefined) {
      clausulas.push({ OR: [{ serie: null }, { serie: filtros.serie }] });
    }
    if (filtros.turno !== undefined) {
      clausulas.push({ OR: [{ turno: null }, { turno: filtros.turno }] });
    }

    return clausulas.length === 0 ? null : { AND: clausulas };
  }

  /**
   * Aluno vê só `PUBLICADO`, dentro da janela de exibição e do seu segmento.
   * Sem matrícula no ano corrente, não vê nada — é o caso do formando.
   */
  private async restringirParaAluno(
    where: Prisma.ComunicadoWhereInput,
    alunoId: string,
  ): Promise<Prisma.ComunicadoWhereInput> {
    const anoLetivo = await this.anosLetivos.anoCorrente();
    const agora = this.relogio.agora();

    const matricula = await this.prisma.perfilAluno.findUnique({
      where: { usuarioId_anoLetivo: { usuarioId: alunoId, anoLetivo } },
      select: { cursoId: true, serie: true, turno: true },
    });

    if (matricula === null) {
      // `id: null` é impossível: garante conjunto vazio sem inventar sentinela.
      return { ...where, id: undefined, AND: [{ id: { in: [] } }] };
    }

    return {
      ...where,
      status: StatusComunicado.PUBLICADO,
      anoLetivo,
      inicioExibicao: { lte: agora },
      fimExibicao: { gte: agora },
      segmentos: this.segmentacao.segmentosQueAlcancam(matricula),
    };
  }
}
