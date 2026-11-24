import {
  Papel,
  StatusComunicado,
  StatusSolicitacao,
} from '@prisma/client';

import { AutorizacoesService } from './autorizacoes.service';
import { ListarAutorizacoesDto } from './dto/autorizacao.dto';
import { AuditoriaService } from '../auditoria/auditoria.service';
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
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';
import { ConflitoService } from '../conflitos/conflito.service';
import { NotificacoesService } from '../notificacoes/notificacoes.service';

const AGORA = new Date('2026-09-01T12:00:00.000Z');
const COMUNICADO = 'uuid-comunicado';
const SOLICITACAO = 'uuid-solicitacao';

function usuario(papel: Papel, id: string): UsuarioAutenticado {
  return {
    id,
    nome: 'Fulano',
    email: `${id}@pidge.test`,
    matricula: null,
    papel,
    precisaTrocarSenha: false,
  };
}

const GREMIO = usuario(Papel.GREMIO, 'uuid-gremio');
const OUTRO_DO_GREMIO = usuario(Papel.GREMIO, 'uuid-gremio-2');
const SA = usuario(Papel.SUPER_ADMIN, 'uuid-sa');

function montar() {
  const tx = {
    comunicado: { update: jest.fn().mockResolvedValue({}) },
    usuario: { findMany: jest.fn().mockResolvedValue([{ id: 'uuid-sa' }, { id: 'uuid-sa-2' }]) },
    solicitacaoAutorizacao: {
      create: jest.fn().mockResolvedValue({ id: SOLICITACAO }),
      update: jest.fn().mockResolvedValue({ id: SOLICITACAO }),
    },
  };

  const prisma = {
    comunicado: { findFirst: jest.fn().mockResolvedValue(null) },
    solicitacaoAutorizacao: {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    $transaction: jest.fn().mockImplementation((entrada: unknown) =>
      typeof entrada === 'function'
        ? (entrada as (cliente: typeof tx) => Promise<unknown>)(tx)
        : Promise.all(entrada as Promise<unknown>[]),
    ),
  };

  const comunicados = { buscar: jest.fn().mockResolvedValue({ id: COMUNICADO }) };
  const conflitos = { detectarNovos: jest.fn().mockResolvedValue([]) };
  const notificacoes = { notificar: jest.fn().mockResolvedValue(1) };
  const auditoria = { registrar: jest.fn().mockResolvedValue(undefined) };

  const servico = new AutorizacoesService(
    prisma as unknown as PrismaService,
    new ComunicadoStateService(),
    comunicados as unknown as ComunicadosService,
    conflitos as unknown as ConflitoService,
    notificacoes as unknown as NotificacoesService,
    auditoria as unknown as AuditoriaService,
    { agora: () => AGORA } as RelogioService,
  );

  return { servico, prisma, tx, comunicados, conflitos, notificacoes, auditoria };
}

describe('AutorizacoesService.solicitar', () => {
  const rascunhoDo = (papel: Papel, status = StatusComunicado.RASCUNHO) => ({
    titulo: 'Festa junina',
    status,
    autor: { papel },
  });

  it('leva o rascunho a AGUARDANDO_AUTORIZACAO e registra quem solicitou', async () => {
    const { servico, prisma, tx } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(rascunhoDo(Papel.GREMIO));

    await servico.solicitar(COMUNICADO, OUTRO_DO_GREMIO);

    expect(tx.comunicado.update).toHaveBeenCalledWith({
      where: { id: COMUNICADO },
      data: { status: StatusComunicado.AGUARDANDO_AUTORIZACAO },
    });
    expect(tx.solicitacaoAutorizacao.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          comunicadoId: COMUNICADO,
          // Não precisa ser o autor: qualquer membro do grêmio solicita.
          solicitanteId: OUTRO_DO_GREMIO.id,
          status: StatusSolicitacao.PENDENTE,
          solicitadoEm: AGORA,
        },
      }),
    );
  });

  it('avisa todos os Super Admins ativos e grava o log', async () => {
    const { servico, prisma, tx, notificacoes, auditoria } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(rascunhoDo(Papel.GREMIO));

    await servico.solicitar(COMUNICADO, GREMIO);

    expect(tx.usuario.findMany).toHaveBeenCalledWith({
      where: { papel: Papel.SUPER_ADMIN, ativo: true, deletadoEm: null },
      select: { id: true },
    });
    expect(notificacoes.notificar).toHaveBeenCalledWith(
      ['uuid-sa', 'uuid-sa-2'],
      {
        tipo: 'AUTORIZACAO_SOLICITADA',
        titulo: 'Autorização solicitada',
        mensagem: 'Fulano pediu autorização para publicar "Festa junina".',
        linkRelativo: `/autorizacoes/${SOLICITACAO}`,
        entidade: 'SolicitacaoAutorizacao',
        entidadeId: SOLICITACAO,
      },
      tx,
    );
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        acao: 'AUTORIZACAO_SOLICITADA',
        entidade: 'SolicitacaoAutorizacao',
        entidadeId: SOLICITACAO,
        atorId: GREMIO.id,
      }),
      tx,
    );
  });

  it.each([Papel.ADMIN, Papel.SUPER_ADMIN])(
    'comunicado de %s não passa por autorização',
    async (papel) => {
      const { servico, prisma, tx } = montar();
      prisma.comunicado.findFirst.mockResolvedValue(rascunhoDo(papel));

      await expect(servico.solicitar(COMUNICADO, GREMIO)).rejects.toThrow(
        SemPermissao,
      );
      expect(tx.comunicado.update).not.toHaveBeenCalled();
    },
  );

  it.each([
    StatusComunicado.AGUARDANDO_AUTORIZACAO,
    StatusComunicado.AUTORIZADO,
    StatusComunicado.REJEITADO,
    StatusComunicado.PUBLICADO,
    StatusComunicado.ARQUIVADO,
  ])('só se solicita a partir de RASCUNHO: %s é TRANSICAO_INVALIDA', async (status) => {
    const { servico, prisma, tx } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(rascunhoDo(Papel.GREMIO, status));

    await expect(servico.solicitar(COMUNICADO, GREMIO)).rejects.toThrow(
      TransicaoInvalida,
    );
    expect(tx.solicitacaoAutorizacao.create).not.toHaveBeenCalled();
  });

  it('comunicado inexistente é 404', async () => {
    const { servico } = montar();

    await expect(servico.solicitar(COMUNICADO, GREMIO)).rejects.toThrow(
      ComunicadoNaoEncontrado,
    );
  });
});

describe('AutorizacoesService.cancelar', () => {
  const aguardando = (solicitanteId: string) => ({
    status: StatusComunicado.AGUARDANDO_AUTORIZACAO,
    solicitacoes: [{ id: SOLICITACAO, solicitanteId }],
  });

  it('quem solicitou cancela: solicitação CANCELADA, comunicado RASCUNHO', async () => {
    const { servico, prisma, tx } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(aguardando(GREMIO.id));

    await servico.cancelar(COMUNICADO, GREMIO);

    expect(tx.solicitacaoAutorizacao.update).toHaveBeenCalledWith({
      where: { id: SOLICITACAO },
      data: { status: StatusSolicitacao.CANCELADA },
    });
    expect(tx.comunicado.update).toHaveBeenCalledWith({
      where: { id: COMUNICADO },
      data: { status: StatusComunicado.RASCUNHO },
    });
  });

  it('o cancelamento vai para o log e não avisa ninguém', async () => {
    const { servico, prisma, tx, notificacoes, auditoria } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(aguardando(GREMIO.id));

    await servico.cancelar(COMUNICADO, GREMIO);

    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        acao: 'AUTORIZACAO_CANCELADA',
        entidadeId: SOLICITACAO,
        atorId: GREMIO.id,
      }),
      tx,
    );
    expect(notificacoes.notificar).not.toHaveBeenCalled();
  });

  it('outro membro do grêmio recebe NAO_E_AUTOR', async () => {
    const { servico, prisma, tx } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(aguardando(GREMIO.id));

    await expect(servico.cancelar(COMUNICADO, OUTRO_DO_GREMIO)).rejects.toThrow(
      NaoEAutor,
    );
    expect(tx.comunicado.update).not.toHaveBeenCalled();
  });

  it.each([
    ['rascunho sem solicitação', { status: StatusComunicado.RASCUNHO, solicitacoes: [] }],
    // AUTORIZADO → RASCUNHO existe no mapa, mas é o caminho do PATCH.
    ['já autorizado', { status: StatusComunicado.AUTORIZADO, solicitacoes: [] }],
    ['já publicado', { status: StatusComunicado.PUBLICADO, solicitacoes: [] }],
  ])('%s não tem o que cancelar', async (_caso, comunicado) => {
    const { servico, prisma, tx } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(comunicado);

    await expect(servico.cancelar(COMUNICADO, GREMIO)).rejects.toThrow(
      TransicaoInvalida,
    );
    expect(tx.comunicado.update).not.toHaveBeenCalled();
  });
});

describe('AutorizacoesService — revisão', () => {
  const pendente = (
    status = StatusSolicitacao.PENDENTE,
    doComunicado = StatusComunicado.AGUARDANDO_AUTORIZACAO,
  ) => ({
    status,
    comunicadoId: COMUNICADO,
    solicitanteId: OUTRO_DO_GREMIO.id,
    comunicado: {
      status: doComunicado,
      titulo: 'Festa junina',
      autorId: GREMIO.id,
    },
  });

  it('aprovar leva a AUTORIZADO, sem publicar, e guarda a observação em parecer', async () => {
    const { servico, prisma, tx } = montar();
    prisma.solicitacaoAutorizacao.findUnique.mockResolvedValue(pendente());

    await servico.aprovar(SOLICITACAO, { observacao: 'Pode publicar.' }, SA);

    expect(tx.comunicado.update).toHaveBeenCalledWith({
      where: { id: COMUNICADO },
      data: { status: StatusComunicado.AUTORIZADO },
    });
    expect(tx.solicitacaoAutorizacao.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: SOLICITACAO },
        data: {
          status: StatusSolicitacao.APROVADA,
          parecer: 'Pode publicar.',
          revisorId: SA.id,
          revisadoEm: AGORA,
        },
      }),
    );
  });

  it.each([
    ['aprovar', 'AUTORIZACAO_APROVADA', 'Autorização aprovada'],
    ['recusar', 'AUTORIZACAO_RECUSADA', 'Autorização recusada'],
  ] as const)('%s avisa quem solicitou e o autor, e grava o log', async (acao, evento, titulo) => {
    const { servico, prisma, tx, notificacoes, auditoria } = montar();
    prisma.solicitacaoAutorizacao.findUnique.mockResolvedValue(pendente());

    if (acao === 'aprovar') {
      await servico.aprovar(SOLICITACAO, {}, SA);
    } else {
      await servico.recusar(SOLICITACAO, { parecer: 'Falta o local.' }, SA);
    }

    expect(notificacoes.notificar).toHaveBeenCalledWith(
      [OUTRO_DO_GREMIO.id, GREMIO.id],
      expect.objectContaining({
        tipo: evento,
        titulo,
        linkRelativo: `/comunicados/${COMUNICADO}`,
      }),
      tx,
    );
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        acao: evento,
        entidade: 'SolicitacaoAutorizacao',
        entidadeId: SOLICITACAO,
        atorId: SA.id,
        antes: { status: StatusSolicitacao.PENDENTE },
      }),
      tx,
    );
  });

  it.each([
    ['ausente', {}],
    ['vazia', { observacao: '' }],
  ])('aprovar com observação %s grava parecer nulo', async (_caso, dto) => {
    const { servico, prisma, tx } = montar();
    prisma.solicitacaoAutorizacao.findUnique.mockResolvedValue(pendente());

    await servico.aprovar(SOLICITACAO, dto, SA);

    expect(tx.solicitacaoAutorizacao.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ parecer: null }) as unknown,
      }),
    );
  });

  it('recusar leva a REJEITADO, com o parecer', async () => {
    const { servico, prisma, tx } = montar();
    prisma.solicitacaoAutorizacao.findUnique.mockResolvedValue(pendente());

    await servico.recusar(SOLICITACAO, { parecer: 'Falta o local.' }, SA);

    expect(tx.comunicado.update).toHaveBeenCalledWith({
      where: { id: COMUNICADO },
      data: { status: StatusComunicado.REJEITADO },
    });
    expect(tx.solicitacaoAutorizacao.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          status: StatusSolicitacao.RECUSADA,
          parecer: 'Falta o local.',
          revisorId: SA.id,
          revisadoEm: AGORA,
        },
      }),
    );
  });

  it.each([
    StatusSolicitacao.APROVADA,
    StatusSolicitacao.RECUSADA,
    StatusSolicitacao.CANCELADA,
  ])('solicitação %s não é revisada de novo', async (status) => {
    const { servico, prisma, tx } = montar();
    prisma.solicitacaoAutorizacao.findUnique.mockResolvedValue(pendente(status));

    await expect(servico.aprovar(SOLICITACAO, {}, SA)).rejects.toThrow(
      TransicaoInvalida,
    );
    await expect(
      servico.recusar(SOLICITACAO, { parecer: 'Não.' }, SA),
    ).rejects.toThrow(TransicaoInvalida);
    expect(tx.comunicado.update).not.toHaveBeenCalled();
  });

  it('solicitação inexistente é AUTORIZACAO_NAO_ENCONTRADA', async () => {
    const { servico } = montar();

    await expect(servico.aprovar(SOLICITACAO, {}, SA)).rejects.toThrow(
      AutorizacaoNaoEncontrada,
    );
    await expect(
      servico.recusar(SOLICITACAO, { parecer: 'Não.' }, SA),
    ).rejects.toThrow(AutorizacaoNaoEncontrada);
  });
});

describe('AutorizacoesService.buscar', () => {
  const detalhe = (extra: Record<string, unknown> = {}) => ({
    id: SOLICITACAO,
    status: StatusSolicitacao.PENDENTE,
    parecer: null,
    solicitadoEm: AGORA,
    revisadoEm: null,
    solicitante: { id: GREMIO.id, nome: 'Grêmio' },
    revisor: null,
    comunicado: {
      id: COMUNICADO,
      titulo: 'Festa junina',
      nivel: 'OPCIONAL',
      status: StatusComunicado.AGUARDANDO_AUTORIZACAO,
      inicioEvento: AGORA,
      fimEvento: AGORA,
      autor: { id: 'uuid-autor', nome: 'Autora' },
      anoLetivo: 2026,
      deletadoEm: null,
      segmentos: [{ cursoId: null, serie: null, turno: null }],
      ...extra,
    },
  });

  it('devolve a solicitação, o preview e os conflitos, sem os campos internos', async () => {
    const { servico, prisma, comunicados, conflitos } = montar();
    prisma.solicitacaoAutorizacao.findUnique.mockResolvedValue(detalhe());
    conflitos.detectarNovos.mockResolvedValue([{ comunicadoId: 'uuid-a' }]);

    const resposta = await servico.buscar(SOLICITACAO, SA);

    expect(resposta.preview).toEqual({ id: COMUNICADO });
    expect(resposta.conflitos).toEqual([{ comunicadoId: 'uuid-a' }]);
    expect(resposta.comunicado).not.toHaveProperty('anoLetivo');
    expect(resposta.comunicado).not.toHaveProperty('deletadoEm');
    expect(resposta.comunicado).not.toHaveProperty('segmentos');
    expect(comunicados.buscar).toHaveBeenCalledWith(COMUNICADO, SA);
    expect(conflitos.detectarNovos).toHaveBeenCalledWith({
      id: COMUNICADO,
      anoLetivo: 2026,
      inicioEvento: AGORA,
      fimEvento: AGORA,
      segmentos: [{ cursoId: null, serie: null, turno: null }],
    });
  });

  it.each([
    ['quem solicitou', GREMIO],
    ['o autor do comunicado', usuario(Papel.GREMIO, 'uuid-autor')],
  ])('%s abre', async (_caso, quem) => {
    const { servico, prisma } = montar();
    prisma.solicitacaoAutorizacao.findUnique.mockResolvedValue(detalhe());

    await expect(servico.buscar(SOLICITACAO, quem)).resolves.toBeDefined();
  });

  it('outro membro do grêmio, sem envolvimento, recebe SEM_PERMISSAO', async () => {
    const { servico, prisma, comunicados } = montar();
    prisma.solicitacaoAutorizacao.findUnique.mockResolvedValue(detalhe());

    await expect(servico.buscar(SOLICITACAO, OUTRO_DO_GREMIO)).rejects.toThrow(
      SemPermissao,
    );
    expect(comunicados.buscar).not.toHaveBeenCalled();
  });

  it('comunicado excluído: preview nulo e nenhum conflito', async () => {
    const { servico, prisma, comunicados, conflitos } = montar();
    prisma.solicitacaoAutorizacao.findUnique.mockResolvedValue(
      detalhe({ deletadoEm: AGORA }),
    );

    const resposta = await servico.buscar(SOLICITACAO, SA);

    expect(resposta.preview).toBeNull();
    expect(resposta.conflitos).toEqual([]);
    expect(comunicados.buscar).not.toHaveBeenCalled();
    expect(conflitos.detectarNovos).not.toHaveBeenCalled();
  });

  it('inexistente é AUTORIZACAO_NAO_ENCONTRADA', async () => {
    const { servico } = montar();

    await expect(servico.buscar(SOLICITACAO, SA)).rejects.toThrow(
      AutorizacaoNaoEncontrada,
    );
  });
});

describe('AutorizacoesService — fila', () => {
  it('ordena por solicitadoEm asc por padrão e aplica os filtros', async () => {
    const { servico, prisma } = montar();
    const de = new Date('2026-09-01T00:00:00.000Z');
    const filtros = Object.assign(new ListarAutorizacoesDto(), {
      status: StatusSolicitacao.PENDENTE,
      solicitanteId: GREMIO.id,
      de,
    });

    await servico.listar(filtros);

    expect(prisma.solicitacaoAutorizacao.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: StatusSolicitacao.PENDENTE,
          solicitanteId: GREMIO.id,
          solicitadoEm: { gte: de, lte: undefined },
        },
        orderBy: { solicitadoEm: 'asc' },
      }),
    );
  });

  it('sem filtro, não restringe nada', async () => {
    const { servico, prisma } = montar();

    await servico.listar(new ListarAutorizacoesDto());

    expect(prisma.solicitacaoAutorizacao.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {} }),
    );
  });

  it('a contagem é só das pendentes', async () => {
    const { servico, prisma } = montar();
    prisma.solicitacaoAutorizacao.count.mockResolvedValue(3);

    expect(await servico.contarPendentes()).toEqual({ pendentes: 3 });
    expect(prisma.solicitacaoAutorizacao.count).toHaveBeenCalledWith({
      where: { status: StatusSolicitacao.PENDENTE },
    });
  });
});
