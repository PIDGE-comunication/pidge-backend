import { Injectable } from '@nestjs/common';
import {
  Papel,
  Prisma,
  StatusComunicado,
  StatusSolicitacao,
} from '@prisma/client';

import {
  AprovarAutorizacaoDto,
  ListarAutorizacoesDto,
  RecusarAutorizacaoDto,
} from './dto/autorizacao.dto';
import type {
  ContagemDeAutorizacoes,
  SolicitacaoDaResposta,
  SolicitacaoDetalhada,
} from './tipos';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { AcaoDeAuditoria } from '../auditoria/acoes';
import type { UsuarioAutenticado } from '../auth/tipos';
import { ComunicadoStateService } from '../comunicados/comunicado-state.service';
import { ComunicadosService } from '../comunicados/comunicados.service';
import {
  AutorizacaoNaoEncontrada,
  ComunicadoNaoEncontrado,
  NaoEAutor,
  SemPermissao,
  TransicaoInvalida,
} from '../comum/erros/erros-de-dominio';
import { paginar, RespostaPaginada } from '../comum/paginacao/resposta-paginada';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';
import { ConflitoService } from '../conflitos/conflito.service';
import { NotificacoesService } from '../notificacoes/notificacoes.service';
import { LINKS } from '../notificacoes/tipos';
import type { TipoDeNotificacao } from '../notificacoes/tipos';

const PESSOA = { select: { id: true, nome: true } } as const;

const SELECAO_DE_SOLICITACAO = {
  id: true,
  status: true,
  parecer: true,
  solicitadoEm: true,
  revisadoEm: true,
  solicitante: PESSOA,
  revisor: PESSOA,
  comunicado: {
    select: {
      id: true,
      titulo: true,
      nivel: true,
      status: true,
      inicioEvento: true,
      fimEvento: true,
      autor: PESSOA,
    },
  },
} satisfies Prisma.SolicitacaoAutorizacaoSelect;

/**
 * Fluxo de autorização do grêmio (§5.6).
 *
 * O grêmio cria comunicado, mas não publica direto: solicita, o Super Admin
 * aprova ou recusa, e só então o autor publica. Aprovar **não** publica.
 *
 * Toda mudança de status do comunicado passa pelo `ComunicadoStateService`, e
 * cada passo escreve em duas tabelas — comunicado e solicitação — na mesma
 * transação. As solicitações antigas nunca são apagadas: são o histórico.
 *
 * Solicitar avisa todos os Super Admins; a decisão avisa quem solicitou e o
 * autor do comunicado (decidido em 05/10/2026). Os quatro passos vão para o
 * `LogAuditoria`.
 */
@Injectable()
export class AutorizacoesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly estados: ComunicadoStateService,
    private readonly comunicados: ComunicadosService,
    private readonly conflitos: ConflitoService,
    private readonly notificacoes: NotificacoesService,
    private readonly auditoria: AuditoriaService,
    private readonly relogio: RelogioService,
  ) {}

  /**
   * `POST /comunicados/:id/autorizacao` — `RASCUNHO` → `AGUARDANDO_AUTORIZACAO`.
   *
   * Qualquer membro do grêmio solicita por qualquer rascunho do grêmio, e fica
   * registrado como solicitante (decidido em 05/10/2026). Comunicado de Admin
   * ou de Super Admin não passa por aqui: eles publicam direto.
   */
  async solicitar(
    comunicadoId: string,
    usuario: UsuarioAutenticado,
  ): Promise<SolicitacaoDaResposta> {
    const comunicado = await this.prisma.comunicado.findFirst({
      where: { id: comunicadoId, deletadoEm: null },
      select: {
        titulo: true,
        status: true,
        autor: { select: { papel: true } },
      },
    });

    if (comunicado === null) {
      throw new ComunicadoNaoEncontrado();
    }

    if (comunicado.autor.papel !== Papel.GREMIO) {
      throw new SemPermissao(
        'Só comunicados do grêmio passam por autorização.',
      );
    }

    this.estados.garantirTransicao(
      comunicado.status,
      StatusComunicado.AGUARDANDO_AUTORIZACAO,
    );

    return this.prisma.$transaction(async (tx) => {
      await tx.comunicado.update({
        where: { id: comunicadoId },
        data: { status: StatusComunicado.AGUARDANDO_AUTORIZACAO },
      });

      const solicitacao = await tx.solicitacaoAutorizacao.create({
        data: {
          comunicadoId,
          solicitanteId: usuario.id,
          status: StatusSolicitacao.PENDENTE,
          solicitadoEm: this.relogio.agora(),
        },
        select: SELECAO_DE_SOLICITACAO,
      });

      const superAdmins = await tx.usuario.findMany({
        where: { papel: Papel.SUPER_ADMIN, ativo: true, deletadoEm: null },
        select: { id: true },
      });

      await this.notificacoes.notificar(
        superAdmins.map((superAdmin) => superAdmin.id),
        {
          tipo: 'AUTORIZACAO_SOLICITADA',
          titulo: 'Autorização solicitada',
          mensagem: `${usuario.nome} pediu autorização para publicar "${comunicado.titulo}".`,
          linkRelativo: LINKS.autorizacao(solicitacao.id),
        },
        tx,
      );

      await this.auditoria.registrar(
        {
          acao: 'AUTORIZACAO_SOLICITADA',
          entidade: 'SolicitacaoAutorizacao',
          entidadeId: solicitacao.id,
          atorId: usuario.id,
          depois: { status: StatusSolicitacao.PENDENTE, comunicadoId },
        },
        tx,
      );

      return solicitacao;
    });
  }

  /**
   * `DELETE /comunicados/:id/autorizacao` — cancela a própria solicitação e
   * devolve o comunicado para `RASCUNHO`. Só vale enquanto ela está pendente.
   */
  async cancelar(
    comunicadoId: string,
    usuario: UsuarioAutenticado,
  ): Promise<void> {
    const comunicado = await this.prisma.comunicado.findFirst({
      where: { id: comunicadoId, deletadoEm: null },
      select: {
        status: true,
        solicitacoes: {
          where: { status: StatusSolicitacao.PENDENTE },
          select: { id: true, solicitanteId: true },
        },
      },
    });

    if (comunicado === null) {
      throw new ComunicadoNaoEncontrado();
    }

    const [pendente] = comunicado.solicitacoes;

    // O mapa de transições também deixa `AUTORIZADO` voltar a `RASCUNHO`, que
    // é o caminho do PATCH. Cancelar só existe para a solicitação em aberto.
    if (
      comunicado.status !== StatusComunicado.AGUARDANDO_AUTORIZACAO ||
      pendente === undefined
    ) {
      throw new TransicaoInvalida(
        'Não há solicitação pendente para cancelar.',
        { status: comunicado.status },
      );
    }

    if (pendente.solicitanteId !== usuario.id) {
      throw new NaoEAutor('Só quem solicitou pode cancelar a solicitação.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.solicitacaoAutorizacao.update({
        where: { id: pendente.id },
        data: { status: StatusSolicitacao.CANCELADA },
      });

      await tx.comunicado.update({
        where: { id: comunicadoId },
        data: { status: StatusComunicado.RASCUNHO },
      });

      await this.auditoria.registrar(
        {
          acao: 'AUTORIZACAO_CANCELADA',
          entidade: 'SolicitacaoAutorizacao',
          entidadeId: pendente.id,
          atorId: usuario.id,
          antes: { status: StatusSolicitacao.PENDENTE },
          depois: { status: StatusSolicitacao.CANCELADA, comunicadoId },
        },
        tx,
      );
    });
  }

  /** `GET /autorizacoes` — a fila de revisão, por ordem de chegada. */
  async listar(
    filtros: ListarAutorizacoesDto,
  ): Promise<RespostaPaginada<SolicitacaoDaResposta>> {
    const where: Prisma.SolicitacaoAutorizacaoWhereInput = {
      ...(filtros.status === undefined ? {} : { status: filtros.status }),
      ...(filtros.solicitanteId === undefined
        ? {}
        : { solicitanteId: filtros.solicitanteId }),
      ...(filtros.de === undefined && filtros.ate === undefined
        ? {}
        : { solicitadoEm: { gte: filtros.de, lte: filtros.ate } }),
    };

    const [dados, total] = await this.prisma.$transaction([
      this.prisma.solicitacaoAutorizacao.findMany({
        where,
        select: SELECAO_DE_SOLICITACAO,
        orderBy: { solicitadoEm: filtros.ordem },
        skip: filtros.pular,
        take: filtros.limite,
      }),
      this.prisma.solicitacaoAutorizacao.count({ where }),
    ]);

    return paginar(dados, total, filtros.page, filtros.limite);
  }

  /** `GET /autorizacoes/contagem` — o badge do menu do Super Admin. */
  async contarPendentes(): Promise<ContagemDeAutorizacoes> {
    const pendentes = await this.prisma.solicitacaoAutorizacao.count({
      where: { status: StatusSolicitacao.PENDENTE },
    });

    return { pendentes };
  }

  /**
   * `GET /autorizacoes/:id` — a solicitação, o comunicado inteiro e os
   * conflitos que a publicação encontraria.
   *
   * Super Admin vê qualquer uma. No grêmio, só quem solicitou e o autor do
   * comunicado — que, com a decisão de 05/10/2026, podem ser pessoas diferentes.
   */
  async buscar(
    id: string,
    usuario: UsuarioAutenticado,
  ): Promise<SolicitacaoDetalhada> {
    const solicitacao = await this.prisma.solicitacaoAutorizacao.findUnique({
      where: { id },
      select: {
        ...SELECAO_DE_SOLICITACAO,
        comunicado: {
          select: {
            ...SELECAO_DE_SOLICITACAO.comunicado.select,
            anoLetivo: true,
            deletadoEm: true,
            segmentos: { select: { cursoId: true, serie: true, turno: true } },
          },
        },
      },
    });

    if (solicitacao === null) {
      throw new AutorizacaoNaoEncontrada();
    }

    const envolvido =
      solicitacao.solicitante.id === usuario.id ||
      solicitacao.comunicado.autor.id === usuario.id;

    if (usuario.papel !== Papel.SUPER_ADMIN && !envolvido) {
      throw new SemPermissao(
        'Só quem solicitou e o autor do comunicado podem ver esta solicitação.',
      );
    }

    const { anoLetivo, deletadoEm, segmentos, ...comunicado } =
      solicitacao.comunicado;

    const excluido = deletadoEm !== null;

    return {
      ...solicitacao,
      comunicado,
      preview: excluido
        ? null
        : await this.comunicados.buscar(comunicado.id, usuario),
      conflitos: excluido
        ? []
        : await this.conflitos.detectarNovos({
            id: comunicado.id,
            anoLetivo,
            inicioEvento: comunicado.inicioEvento,
            fimEvento: comunicado.fimEvento,
            segmentos,
          }),
    };
  }

  /**
   * `POST /autorizacoes/:id/aprovar` — → `AUTORIZADO`. Não publica: o autor
   * ainda precisa chamar `/publicar`, e qualquer edição antes disso invalida a
   * autorização (§5.6).
   */
  async aprovar(
    id: string,
    dto: AprovarAutorizacaoDto,
    superAdmin: UsuarioAutenticado,
  ): Promise<SolicitacaoDaResposta> {
    const observacao = dto.observacao ?? '';

    return this.revisar(id, superAdmin, {
      solicitacao: StatusSolicitacao.APROVADA,
      comunicado: StatusComunicado.AUTORIZADO,
      evento: 'AUTORIZACAO_APROVADA',
      titulo: 'Autorização aprovada',
      mensagem: (comunicado) =>
        `"${comunicado}" foi autorizado. Agora é só publicar.`,
      // Guardada em `parecer`: a tabela não tem coluna própria para ela.
      parecer: observacao.length > 0 ? observacao : null,
    });
  }

  /** `POST /autorizacoes/:id/recusar` — → `REJEITADO`, com o parecer. */
  async recusar(
    id: string,
    dto: RecusarAutorizacaoDto,
    superAdmin: UsuarioAutenticado,
  ): Promise<SolicitacaoDaResposta> {
    return this.revisar(id, superAdmin, {
      solicitacao: StatusSolicitacao.RECUSADA,
      comunicado: StatusComunicado.REJEITADO,
      evento: 'AUTORIZACAO_RECUSADA',
      titulo: 'Autorização recusada',
      mensagem: (comunicado) =>
        `"${comunicado}" não foi autorizado. Veja o parecer, edite e reenvie.`,
      parecer: dto.parecer,
    });
  }

  private async revisar(
    id: string,
    superAdmin: UsuarioAutenticado,
    decisao: {
      solicitacao: StatusSolicitacao;
      comunicado: StatusComunicado;
      parecer: string | null;
      /** O mesmo nome serve de tipo de notificação e de ação de auditoria. */
      evento: TipoDeNotificacao & AcaoDeAuditoria;
      titulo: string;
      mensagem: (tituloDoComunicado: string) => string;
    },
  ): Promise<SolicitacaoDaResposta> {
    const solicitacao = await this.prisma.solicitacaoAutorizacao.findUnique({
      where: { id },
      select: {
        status: true,
        comunicadoId: true,
        solicitanteId: true,
        comunicado: { select: { status: true, titulo: true, autorId: true } },
      },
    });

    if (solicitacao === null) {
      throw new AutorizacaoNaoEncontrada();
    }

    if (solicitacao.status !== StatusSolicitacao.PENDENTE) {
      throw new TransicaoInvalida('Esta solicitação já foi encerrada.', {
        status: solicitacao.status,
      });
    }

    this.estados.garantirTransicao(
      solicitacao.comunicado.status,
      decisao.comunicado,
    );

    return this.prisma.$transaction(async (tx) => {
      await tx.comunicado.update({
        where: { id: solicitacao.comunicadoId },
        data: { status: decisao.comunicado },
      });

      const revisada = await tx.solicitacaoAutorizacao.update({
        where: { id },
        data: {
          status: decisao.solicitacao,
          parecer: decisao.parecer,
          revisorId: superAdmin.id,
          revisadoEm: this.relogio.agora(),
        },
        select: SELECAO_DE_SOLICITACAO,
      });

      // Quem pediu e quem vai publicar — que podem ser a mesma pessoa.
      await this.notificacoes.notificar(
        [solicitacao.solicitanteId, solicitacao.comunicado.autorId],
        {
          tipo: decisao.evento,
          titulo: decisao.titulo,
          mensagem: decisao.mensagem(solicitacao.comunicado.titulo),
          linkRelativo: LINKS.comunicado(solicitacao.comunicadoId),
        },
        tx,
      );

      await this.auditoria.registrar(
        {
          acao: decisao.evento,
          entidade: 'SolicitacaoAutorizacao',
          entidadeId: id,
          atorId: superAdmin.id,
          antes: { status: solicitacao.status },
          depois: {
            status: decisao.solicitacao,
            comunicadoId: solicitacao.comunicadoId,
            parecer: decisao.parecer,
          },
        },
        tx,
      );

      return revisada;
    });
  }
}
