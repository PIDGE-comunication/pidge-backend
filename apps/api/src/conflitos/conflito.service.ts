import { Injectable } from '@nestjs/common';
import {
  Papel,
  Prisma,
  StatusComunicado,
  StatusConflito,
} from '@prisma/client';

import {
  AutorizarConvivenciaDto,
  ListarConflitosDto,
  VerificarConflitosDto,
} from './dto/conflito.dto';
import {
  JanelaDoEvento,
  minutosSobrepostos,
  segmentosEmComum,
  seSobrepoem,
} from './sobreposicao';
import type {
  ConflitoDaResposta,
  ConflitoPotencial,
  ContagemDeConflitos,
  ResultadoDaVerificacao,
  SegmentoEmComum,
} from './tipos';
import { AnosLetivosService } from '../anos-letivos/anos-letivos.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioAutenticado } from '../auth/tipos';
import { SegmentacaoService, Segmento } from '../comunicados/segmentacao.service';
import {
  ComunicadoNaoEncontrado,
  ConflitoDeAgenda,
  ConflitoNaoEncontrado,
  SemPermissao,
  TransicaoInvalida,
} from '../comum/erros/erros-de-dominio';
import { paginar, RespostaPaginada } from '../comum/paginacao/resposta-paginada';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';
import { NotificacoesService } from '../notificacoes/notificacoes.service';
import { ALVOS } from '../notificacoes/tipos';

/** Cliente do Prisma dentro ou fora de transação, como no fan-out. */
type Cliente = Prisma.TransactionClient;

/** O que a detecção precisa saber do comunicado que quer ocupar o horário. */
export interface AlvoDaDeteccao extends JanelaDoEvento {
  /** `null` no dry-run de um comunicado que ainda não foi criado. */
  id: string | null;
  anoLetivo: number;
  segmentos: Segmento[];
}

/**
 * Conflito que ainda vale: o par já foi visto, e não se pede confirmação de
 * novo para ele. `RESOLVIDO` fica de fora — se o par voltar a se sobrepor, é
 * uma sobreposição nova (§6.3).
 */
const STATUS_EM_ABERTO = [
  StatusConflito.PENDENTE,
  StatusConflito.CONVIVENCIA_AUTORIZADA,
];

const SEM_CURSO = 'Todos';

const COMUNICADO_DO_CONFLITO = {
  select: {
    id: true,
    titulo: true,
    nivel: true,
    status: true,
    anoLetivo: true,
    deletadoEm: true,
    inicioEvento: true,
    fimEvento: true,
    local: true,
    autor: { select: { id: true, nome: true } },
    segmentos: {
      select: {
        id: true,
        cursoId: true,
        serie: true,
        turno: true,
        curso: { select: { id: true, nome: true, sigla: true } },
      },
    },
  },
} satisfies Prisma.ComunicadoDefaultArgs;

const SELECAO_DE_CONFLITO = {
  id: true,
  status: true,
  alunosAfetados: true,
  detectadoEm: true,
  resolvidoEm: true,
  observacao: true,
  resolvidoPor: { select: { id: true, nome: true } },
  comunicadoA: COMUNICADO_DO_CONFLITO,
  comunicadoB: COMUNICADO_DO_CONFLITO,
} satisfies Prisma.ConflitoSelect;

type ConflitoCarregado = Prisma.ConflitoGetPayload<{
  select: typeof SELECAO_DE_CONFLITO;
}>;

type ComunicadoCarregado = ConflitoCarregado['comunicadoA'];

/**
 * Detecção, registro e reavaliação de conflitos de agenda (§6.2 e §6.3).
 *
 * Conflito é horário de evento sobreposto **e** público em comum (§2.1). Não há
 * rota para resolver um: a resolução é consequência de editar, despublicar,
 * arquivar ou excluir um dos dois comunicados, e quem a percebe é `reavaliar`.
 *
 * Registrar notifica `CONFLITO_DETECTADO` e grava `LogAuditoria`; resolver
 * notifica `CONFLITO_RESOLVIDO`. Tudo na transação de quem publica ou edita.
 */
@Injectable()
export class ConflitoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly segmentacao: SegmentacaoService,
    private readonly anosLetivos: AnosLetivosService,
    private readonly notificacoes: NotificacoesService,
    private readonly auditoria: AuditoriaService,
    private readonly relogio: RelogioService,
  ) {}

  // --- detecção --------------------------------------------------------------

  /**
   * O passo 3 da §6.2: comunicados `PUBLICADO` que ocupam o mesmo horário para
   * parte do mesmo público. Sem evento, não há conflito possível.
   */
  async detectar(
    alvo: AlvoDaDeteccao,
    tx: Cliente = this.prisma,
  ): Promise<ConflitoPotencial[]> {
    if (
      alvo.inicioEvento === null ||
      alvo.fimEvento === null ||
      alvo.fimEvento <= alvo.inicioEvento
    ) {
      return [];
    }

    const noMesmoHorario = await tx.comunicado.findMany({
      where: {
        status: StatusComunicado.PUBLICADO,
        deletadoEm: null,
        ...(alvo.id === null ? {} : { id: { not: alvo.id } }),
        inicioEvento: { lt: alvo.fimEvento },
        fimEvento: { gt: alvo.inicioEvento },
      },
      select: {
        id: true,
        titulo: true,
        anoLetivo: true,
        inicioEvento: true,
        fimEvento: true,
        autor: { select: { id: true, nome: true } },
        segmentos: { select: { cursoId: true, serie: true, turno: true } },
      },
      orderBy: [{ inicioEvento: 'asc' }, { criadoEm: 'asc' }],
    });

    // A interseção de segmentos é a de `SegmentacaoService`, a mesma regra da
    // §2.2 — e não um filtro remontado aqui (HANDOFF, armadilha nº 1).
    const candidatos = noMesmoHorario.filter((outro) =>
      this.segmentacao.publicosSeCruzam(alvo.segmentos, outro.segmentos),
    );

    if (candidatos.length === 0) {
      return [];
    }

    const nomes = await this.nomesDosCursos(
      [alvo.segmentos, ...candidatos.map((outro) => outro.segmentos)].flat(),
      tx,
    );

    const potenciais: ConflitoPotencial[] = [];

    for (const outro of candidatos) {
      // O `where` já garantiu que há evento; o `if` é para o compilador.
      if (outro.inicioEvento === null || outro.fimEvento === null) {
        continue;
      }

      potenciais.push({
        comunicadoId: outro.id,
        titulo: outro.titulo,
        autor: outro.autor,
        inicioEvento: outro.inicioEvento,
        fimEvento: outro.fimEvento,
        minutosSobrepostos: minutosSobrepostos(alvo, outro),
        alunosAfetados: await this.contarAlunosEmComum(alvo, outro, tx),
        segmentosEmComum: segmentosEmComum(alvo.segmentos, outro.segmentos).map(
          (segmento): SegmentoEmComum => ({
            ...segmento,
            curso:
              segmento.cursoId === null
                ? SEM_CURSO
                : (nomes.get(segmento.cursoId) ?? '(curso removido)'),
          }),
        ),
      });
    }

    return potenciais;
  }

  /**
   * Os conflitos que a operação ainda precisa confirmar: os detectados, menos
   * os pares que já têm conflito em aberto. É o que a §6.3 chama de "novas
   * sobreposições" — editar o título de um comunicado que já convive com outro
   * não pede confirmação de novo.
   */
  async detectarNovos(
    alvo: AlvoDaDeteccao,
    tx: Cliente = this.prisma,
  ): Promise<ConflitoPotencial[]> {
    const potenciais = await this.detectar(alvo, tx);

    if (alvo.id === null || potenciais.length === 0) {
      return potenciais;
    }

    const outros = potenciais.map((potencial) => potencial.comunicadoId);

    const emAberto = await tx.conflito.findMany({
      where: {
        status: { in: STATUS_EM_ABERTO },
        OR: [
          { comunicadoAId: alvo.id, comunicadoBId: { in: outros } },
          { comunicadoBId: alvo.id, comunicadoAId: { in: outros } },
        ],
      },
      select: { comunicadoAId: true, comunicadoBId: true },
    });

    const jaVistos = new Set(
      emAberto.map((conflito) =>
        conflito.comunicadoAId === alvo.id
          ? conflito.comunicadoBId
          : conflito.comunicadoAId,
      ),
    );

    return potenciais.filter(
      (potencial) => !jaVistos.has(potencial.comunicadoId),
    );
  }

  /**
   * Os passos 4a a 4c da §6.2: devolve os conflitos novos já confirmados, ou
   * lança `409 CONFLITO_DE_AGENDA` com os que `confirmarConflitos` não cobre.
   *
   * Roda de novo a cada chamada, então um conflito que surgir entre o aviso e a
   * confirmação volta no 409 — é o que evita a corrida.
   */
  async exigirConfirmacao(
    alvo: AlvoDaDeteccao,
    confirmados: string[],
  ): Promise<ConflitoPotencial[]> {
    const novos = await this.detectarNovos(alvo);

    const naoCobertos = novos.filter(
      (potencial) => !confirmados.includes(potencial.comunicadoId),
    );

    if (naoCobertos.length > 0) {
      throw new ConflitoDeAgenda(
        naoCobertos.length === 1
          ? '1 comunicado já ocupa esse horário para parte do público.'
          : `${String(naoCobertos.length)} comunicados já ocupam esse horário para parte do público.`,
        { conflitos: naoCobertos },
      );
    }

    return novos;
  }

  /** `POST /comunicados/verificar-conflitos` — dry-run, não persiste nada. */
  async verificar(dto: VerificarConflitosDto): Promise<ResultadoDaVerificacao> {
    const segmentos: Segmento[] = dto.segmentos.map((segmento) => ({
      cursoId: segmento.cursoId ?? null,
      serie: segmento.serie ?? null,
      turno: segmento.turno ?? null,
    }));

    const janela = { inicioEvento: dto.inicioEvento, fimEvento: dto.fimEvento };

    if (dto.comunicadoId === undefined) {
      return {
        conflitos: await this.detectarNovos({
          id: null,
          anoLetivo: await this.anosLetivos.anoCorrente(),
          segmentos,
          ...janela,
        }),
      };
    }

    const existente = await this.prisma.comunicado.findFirst({
      where: { id: dto.comunicadoId, deletadoEm: null },
      select: { anoLetivo: true },
    });

    if (existente === null) {
      throw new ComunicadoNaoEncontrado();
    }

    return {
      conflitos: await this.detectarNovos({
        id: dto.comunicadoId,
        anoLetivo: existente.anoLetivo,
        segmentos,
        ...janela,
      }),
    };
  }

  // --- escrita, sempre na transação de quem chama ----------------------------

  /**
   * Grava os conflitos confirmados (§6.2, passo 4c). A é o comunicado que já
   * estava publicado; B é `comunicadoId`, o que foi publicado ou editado por
   * cima.
   *
   * O par é único no banco, então um conflito `RESOLVIDO` que volta a existir
   * reaproveita a linha: volta a `PENDENTE`, com a data de agora.
   *
   * Cada conflito registrado vai para o `LogAuditoria` e avisa o autor de A
   * (`CONFLITO_DETECTADO`) — a não ser que ele seja o próprio `atorId`, que
   * acabou de confirmar o conflito no aviso e não precisa ser avisado dele.
   */
  async registrar(
    comunicadoId: string,
    confirmados: ConflitoPotencial[],
    atorId: string,
    tx: Cliente,
  ): Promise<void> {
    if (confirmados.length === 0) {
      return;
    }

    const agora = this.relogio.agora();

    const porCima = await tx.comunicado.findUniqueOrThrow({
      where: { id: comunicadoId },
      select: { titulo: true },
    });

    for (const potencial of confirmados) {
      const anterior = await tx.conflito.findFirst({
        where: this.doPar(comunicadoId, potencial.comunicadoId),
        select: { id: true },
      });

      const conflito =
        anterior === null
          ? await tx.conflito.create({
              data: {
                comunicadoAId: potencial.comunicadoId,
                comunicadoBId: comunicadoId,
                status: StatusConflito.PENDENTE,
                alunosAfetados: potencial.alunosAfetados,
                detectadoEm: agora,
              },
              select: { id: true },
            })
          : await tx.conflito.update({
              where: { id: anterior.id },
              data: {
                status: StatusConflito.PENDENTE,
                alunosAfetados: potencial.alunosAfetados,
                detectadoEm: agora,
                resolvidoEm: null,
                resolvidoPorId: null,
                observacao: null,
              },
              select: { id: true },
            });

      await this.auditoria.registrar(
        {
          acao: 'CONFLITO_REGISTRADO',
          entidade: 'Conflito',
          entidadeId: conflito.id,
          atorId,
          depois: {
            comunicadoAId: potencial.comunicadoId,
            comunicadoBId: comunicadoId,
            alunosAfetados: potencial.alunosAfetados,
            minutosSobrepostos: potencial.minutosSobrepostos,
          },
        },
        tx,
      );

      if (potencial.autor.id !== atorId) {
        await this.notificacoes.notificar(
          [potencial.autor.id],
          {
            tipo: 'CONFLITO_DETECTADO',
            titulo: 'Conflito de agenda',
            mensagem: `"${porCima.titulo}" foi publicado no mesmo horário de "${potencial.titulo}".`,
            ...ALVOS.conflito(conflito.id),
          },
          tx,
        );
      }
    }
  }

  /**
   * Reavaliação da §6.3. Chamar depois de editar um publicado, despublicar,
   * arquivar ou excluir — já com o comunicado no estado novo.
   *
   * Conflito `PENDENTE` cujo par não conflita mais vira `RESOLVIDO`, em nome de
   * quem fez a mudança. `CONVIVENCIA_AUTORIZADA` nunca é rebaixada aqui: a
   * autorização do Super Admin continua valendo enquanto houver o que
   * autorizar (decidido em 05/10/2026). Nos pares que seguem em conflito, só
   * `alunosAfetados` é atualizado.
   */
  async reavaliar(
    comunicadoId: string,
    /** Nulo quando quem muda é o sistema — o arquivamento automático. */
    atorId: string | null,
    tx: Cliente = this.prisma,
    /**
     * `notificar: false` resolve sem avisar ninguém. É o caso do arquivamento
     * automático por fim da exibição: o evento já passou e o aviso de
     * "conflito resolvido" seria ruído (decidido em 24/11/2026).
     */
    opcoes: { notificar?: boolean } = {},
  ): Promise<{ resolvidos: number }> {
    const notificar = opcoes.notificar ?? true;
    const emAberto = await tx.conflito.findMany({
      where: {
        status: { in: STATUS_EM_ABERTO },
        OR: [{ comunicadoAId: comunicadoId }, { comunicadoBId: comunicadoId }],
      },
      select: {
        id: true,
        status: true,
        alunosAfetados: true,
        comunicadoA: COMUNICADO_DO_CONFLITO,
        comunicadoB: COMUNICADO_DO_CONFLITO,
      },
    });

    let resolvidos = 0;

    for (const conflito of emAberto) {
      const { comunicadoA: a, comunicadoB: b } = conflito;

      if (!this.aindaConflitam(a, b)) {
        if (conflito.status === StatusConflito.PENDENTE) {
          await tx.conflito.update({
            where: { id: conflito.id },
            data: {
              status: StatusConflito.RESOLVIDO,
              resolvidoEm: this.relogio.agora(),
              resolvidoPorId: atorId,
            },
          });

          if (notificar) {
            await this.notificacoes.notificar(
              [a.autor.id, b.autor.id],
              {
                tipo: 'CONFLITO_RESOLVIDO',
                titulo: 'Conflito resolvido',
                mensagem: `"${a.titulo}" e "${b.titulo}" não disputam mais o mesmo horário.`,
                ...ALVOS.conflito(conflito.id),
              },
              tx,
            );
          }

          resolvidos += 1;
        }
        continue;
      }

      const alunosAfetados = await this.contarAlunosEmComum(a, b, tx);

      if (alunosAfetados !== conflito.alunosAfetados) {
        await tx.conflito.update({
          where: { id: conflito.id },
          data: { alunosAfetados },
        });
      }
    }

    return { resolvidos };
  }

  // --- leitura (§5.7) --------------------------------------------------------

  /** `GET /conflitos` — AD/GR veem os que envolvem comunicados seus; SA, todos. */
  async listar(
    filtros: ListarConflitosDto,
    usuario: UsuarioAutenticado,
  ): Promise<RespostaPaginada<ConflitoDaResposta>> {
    const where: Prisma.ConflitoWhereInput = {
      ...this.escopoDe(usuario),
      ...(filtros.status === undefined ? {} : { status: filtros.status }),
    };

    const [registros, total] = await this.prisma.$transaction([
      this.prisma.conflito.findMany({
        where,
        select: SELECAO_DE_CONFLITO,
        orderBy: { detectadoEm: filtros.ordem },
        skip: filtros.pular,
        take: filtros.limite,
      }),
      this.prisma.conflito.count({ where }),
    ]);

    return paginar(
      registros.map((registro) => this.paraResposta(registro)),
      total,
      filtros.page,
      filtros.limite,
    );
  }

  /** `GET /conflitos/contagem` — o badge de pendências, no mesmo escopo da lista. */
  async contarPendentes(
    usuario: UsuarioAutenticado,
  ): Promise<ContagemDeConflitos> {
    const pendentes = await this.prisma.conflito.count({
      where: { ...this.escopoDe(usuario), status: StatusConflito.PENDENTE },
    });

    return { pendentes };
  }

  /** `GET /conflitos/:id` — só para os dois autores e para o Super Admin. */
  async buscar(
    id: string,
    usuario: UsuarioAutenticado,
  ): Promise<ConflitoDaResposta> {
    const conflito = await this.prisma.conflito.findUnique({
      where: { id },
      select: SELECAO_DE_CONFLITO,
    });

    if (conflito === null) {
      throw new ConflitoNaoEncontrado();
    }

    const envolvido =
      conflito.comunicadoA.autor.id === usuario.id ||
      conflito.comunicadoB.autor.id === usuario.id;

    if (usuario.papel !== Papel.SUPER_ADMIN && !envolvido) {
      throw new SemPermissao(
        'Só os autores dos dois comunicados podem ver este conflito.',
      );
    }

    return this.paraResposta(conflito);
  }

  /**
   * `GET /comunicados/:id/conflitos` — abertos e resolvidos daquele comunicado.
   * Aberta a toda a gestão, como manda a §5.4.
   */
  async doComunicado(comunicadoId: string): Promise<ConflitoDaResposta[]> {
    const comunicado = await this.prisma.comunicado.findFirst({
      where: { id: comunicadoId, deletadoEm: null },
      select: { id: true },
    });

    if (comunicado === null) {
      throw new ComunicadoNaoEncontrado();
    }

    const registros = await this.prisma.conflito.findMany({
      where: {
        OR: [{ comunicadoAId: comunicadoId }, { comunicadoBId: comunicadoId }],
      },
      select: SELECAO_DE_CONFLITO,
      orderBy: { detectadoEm: 'desc' },
    });

    return registros.map((registro) => this.paraResposta(registro));
  }

  /**
   * `POST /conflitos/:id/autorizar-convivencia` — a válvula de escape do Super
   * Admin, para quando os dois eventos realmente podem coexistir (§5.7).
   */
  async autorizarConvivencia(
    id: string,
    dto: AutorizarConvivenciaDto,
    superAdmin: UsuarioAutenticado,
  ): Promise<ConflitoDaResposta> {
    const conflito = await this.prisma.conflito.findUnique({
      where: { id },
      select: { status: true },
    });

    if (conflito === null) {
      throw new ConflitoNaoEncontrado();
    }

    if (conflito.status !== StatusConflito.PENDENTE) {
      throw new TransicaoInvalida(
        'Só um conflito pendente pode ter a convivência autorizada.',
        { status: conflito.status },
      );
    }

    const atualizado = await this.prisma.$transaction(async (tx) => {
      const autorizado = await tx.conflito.update({
        where: { id },
        data: {
          status: StatusConflito.CONVIVENCIA_AUTORIZADA,
          observacao: dto.observacao,
          resolvidoPorId: superAdmin.id,
          resolvidoEm: this.relogio.agora(),
        },
        select: SELECAO_DE_CONFLITO,
      });

      await this.auditoria.registrar(
        {
          acao: 'CONFLITO_CONVIVENCIA_AUTORIZADA',
          entidade: 'Conflito',
          entidadeId: id,
          atorId: superAdmin.id,
          antes: { status: conflito.status },
          depois: {
            status: StatusConflito.CONVIVENCIA_AUTORIZADA,
            observacao: dto.observacao,
          },
        },
        tx,
      );

      return autorizado;
    });

    return this.paraResposta(atualizado);
  }

  /**
   * `POST /conflitos/:id/ciente` — o autor diz que viu; o conflito segue como
   * está (§5.7). O que muda é a notificação: as que o usuário tem sobre este
   * conflito passam a lidas.
   *
   * Só para os dois autores. O Super Admin que não é autor de nenhum dos dois
   * não recebeu notificação deste conflito e não tem de que estar ciente.
   */
  async marcarCiente(id: string, usuario: UsuarioAutenticado): Promise<void> {
    const conflito = await this.prisma.conflito.findUnique({
      where: { id },
      select: {
        comunicadoA: { select: { autorId: true } },
        comunicadoB: { select: { autorId: true } },
      },
    });

    if (conflito === null) {
      throw new ConflitoNaoEncontrado();
    }

    const envolvido =
      conflito.comunicadoA.autorId === usuario.id ||
      conflito.comunicadoB.autorId === usuario.id;

    if (!envolvido) {
      throw new SemPermissao(
        'Só os autores dos dois comunicados podem marcar ciência deste conflito.',
      );
    }

    await this.notificacoes.marcarLidasDaEntidade(usuario.id, 'Conflito', id);
  }

  // --- apoio -----------------------------------------------------------------

  /** Os dois continuam publicados, no mesmo horário e com público em comum? */
  private aindaConflitam(a: ComunicadoCarregado, b: ComunicadoCarregado): boolean {
    const publicados = [a, b].every(
      (comunicado) =>
        comunicado.status === StatusComunicado.PUBLICADO &&
        comunicado.deletadoEm === null,
    );

    return (
      publicados &&
      seSobrepoem(a, b) &&
      this.segmentacao.publicosSeCruzam(a.segmentos, b.segmentos)
    );
  }

  /** Alunos que estão no público dos dois comunicados ao mesmo tempo. */
  private async contarAlunosEmComum(
    a: { segmentos: Segmento[]; anoLetivo: number },
    b: { segmentos: Segmento[]; anoLetivo: number },
    tx: Cliente,
  ): Promise<number> {
    return tx.perfilAluno.count({
      where: {
        AND: [
          this.segmentacao.filtroDeMatriculas(a.segmentos, a.anoLetivo),
          this.segmentacao.filtroDeMatriculas(b.segmentos, b.anoLetivo),
        ],
      },
    });
  }

  private async nomesDosCursos(
    segmentos: Segmento[],
    tx: Cliente,
  ): Promise<Map<string, string>> {
    const ids = [
      ...new Set(
        segmentos
          .map((segmento) => segmento.cursoId)
          .filter((cursoId): cursoId is string => cursoId !== null),
      ),
    ];

    if (ids.length === 0) {
      return new Map();
    }

    const cursos = await tx.curso.findMany({
      where: { id: { in: ids } },
      select: { id: true, nome: true },
    });

    return new Map(cursos.map((curso) => [curso.id, curso.nome]));
  }

  /** O par, em qualquer das duas ordens. */
  private doPar(umId: string, outroId: string): Prisma.ConflitoWhereInput {
    return {
      OR: [
        { comunicadoAId: umId, comunicadoBId: outroId },
        { comunicadoAId: outroId, comunicadoBId: umId },
      ],
    };
  }

  private escopoDe(usuario: UsuarioAutenticado): Prisma.ConflitoWhereInput {
    if (usuario.papel === Papel.SUPER_ADMIN) {
      return {};
    }

    return {
      OR: [
        { comunicadoA: { autorId: usuario.id } },
        { comunicadoB: { autorId: usuario.id } },
      ],
    };
  }

  private paraResposta(conflito: ConflitoCarregado): ConflitoDaResposta {
    const semCamposInternos = ({
      anoLetivo: _anoLetivo,
      deletadoEm: _deletadoEm,
      ...comunicado
    }: ComunicadoCarregado) => comunicado;

    return {
      id: conflito.id,
      status: conflito.status,
      alunosAfetados: conflito.alunosAfetados,
      minutosSobrepostos: minutosSobrepostos(
        conflito.comunicadoA,
        conflito.comunicadoB,
      ),
      detectadoEm: conflito.detectadoEm,
      resolvidoEm: conflito.resolvidoEm,
      resolvidoPor: conflito.resolvidoPor,
      observacao: conflito.observacao,
      comunicadoA: semCamposInternos(conflito.comunicadoA),
      comunicadoB: semCamposInternos(conflito.comunicadoB),
    };
  }
}
