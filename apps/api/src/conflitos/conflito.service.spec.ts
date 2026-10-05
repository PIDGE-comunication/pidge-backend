import {
  Prisma,
  Serie,
  StatusComunicado,
  StatusConflito,
  Turno,
} from '@prisma/client';

import { AlvoDaDeteccao, ConflitoService } from './conflito.service';
import type { ConflitoPotencial } from './tipos';
import { AnosLetivosService } from '../anos-letivos/anos-letivos.service';
import { SegmentacaoService } from '../comunicados/segmentacao.service';
import { ConflitoDeAgenda } from '../comum/erros/erros-de-dominio';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';

const AGORA = new Date('2026-09-01T12:00:00.000Z');
const ATOR = 'uuid-ator';
const ALVO = 'uuid-alvo';

const as = (hora: string): Date => new Date(`2026-09-14T${hora}:00.000Z`);

const TERCEIRO_TARDE = { cursoId: null, serie: Serie.TERCEIRO, turno: Turno.TARDE };
const PRIMEIRO_MANHA = { cursoId: null, serie: Serie.PRIMEIRO, turno: Turno.MANHA };

function alvo(extra: Partial<AlvoDaDeteccao> = {}): AlvoDaDeteccao {
  return {
    id: ALVO,
    anoLetivo: 2026,
    inicioEvento: as('14:00'),
    fimEvento: as('16:00'),
    segmentos: [TERCEIRO_TARDE],
    ...extra,
  };
}

/** Linha de comunicado como a detecção a lê do banco. */
function publicado(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    titulo: `Comunicado ${id}`,
    anoLetivo: 2026,
    inicioEvento: as('15:00'),
    fimEvento: as('17:00'),
    autor: { id: `autor-${id}`, nome: 'Coordenação' },
    segmentos: [TERCEIRO_TARDE],
    ...extra,
  };
}

function clienteFalso() {
  return {
    comunicado: { findMany: jest.fn().mockResolvedValue([]) },
    conflito: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
    },
    perfilAluno: { count: jest.fn().mockResolvedValue(87) },
    curso: { findMany: jest.fn().mockResolvedValue([]) },
  };
}

type ClienteFalso = ReturnType<typeof clienteFalso>;

const comoTx = (cliente: ClienteFalso): Prisma.TransactionClient =>
  cliente as unknown as Prisma.TransactionClient;

function montar() {
  const prisma = clienteFalso();

  const servico = new ConflitoService(
    prisma as unknown as PrismaService,
    new SegmentacaoService({} as PrismaService, {} as AnosLetivosService),
    {} as AnosLetivosService,
    { agora: () => AGORA } as RelogioService,
  );

  return { servico, prisma };
}

function potencial(comunicadoId: string): ConflitoPotencial {
  return {
    comunicadoId,
    titulo: 'Reunião de pais',
    autor: { id: 'uuid-autor', nome: 'Coordenação' },
    inicioEvento: as('15:00'),
    fimEvento: as('17:00'),
    minutosSobrepostos: 60,
    alunosAfetados: 87,
    segmentosEmComum: [],
  };
}

describe('ConflitoService.detectar', () => {
  it('busca só PUBLICADO, não excluído, diferente do alvo e no mesmo horário (§6.2)', async () => {
    const { servico, prisma } = montar();

    await servico.detectar(alvo());

    expect(prisma.comunicado.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: StatusComunicado.PUBLICADO,
          deletadoEm: null,
          id: { not: ALVO },
          inicioEvento: { lt: as('16:00') },
          fimEvento: { gt: as('14:00') },
        },
      }),
    );
  });

  it('no dry-run de comunicado novo não há id a excluir', async () => {
    const { servico, prisma } = montar();

    await servico.detectar(alvo({ id: null }));

    const { where } = (
      prisma.comunicado.findMany.mock.calls[0] as [{ where: object }]
    )[0];
    expect(where).not.toHaveProperty('id');
  });

  it.each([
    ['sem evento', { inicioEvento: null, fimEvento: null }],
    ['sem fim', { fimEvento: null }],
    ['fim antes do início', { inicioEvento: as('16:00'), fimEvento: as('14:00') }],
  ])('%s: não há conflito possível e nem consulta o banco', async (_caso, janela) => {
    const { servico, prisma } = montar();

    expect(await servico.detectar(alvo(janela))).toEqual([]);
    expect(prisma.comunicado.findMany).not.toHaveBeenCalled();
  });

  it('mesmo horário para público diferente não é conflito', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findMany.mockResolvedValue([
      publicado('a', { segmentos: [PRIMEIRO_MANHA] }),
    ]);

    expect(await servico.detectar(alvo())).toEqual([]);
    expect(prisma.perfilAluno.count).not.toHaveBeenCalled();
  });

  it('devolve o choque no formato do 409 da §6.2', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findMany.mockResolvedValue([publicado('a')]);

    expect(await servico.detectar(alvo())).toEqual([
      {
        comunicadoId: 'a',
        titulo: 'Comunicado a',
        autor: { id: 'autor-a', nome: 'Coordenação' },
        inicioEvento: as('15:00'),
        fimEvento: as('17:00'),
        minutosSobrepostos: 60,
        alunosAfetados: 87,
        segmentosEmComum: [
          { cursoId: null, curso: 'Todos', serie: Serie.TERCEIRO, turno: Turno.TARDE },
        ],
      },
    ]);
  });

  it('nomeia o curso do recorte em comum', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findMany.mockResolvedValue([
      publicado('a', {
        segmentos: [{ cursoId: 'uuid-ds', serie: null, turno: null }],
      }),
    ]);
    prisma.curso.findMany.mockResolvedValue([
      { id: 'uuid-ds', nome: 'Desenvolvimento de Sistemas' },
    ]);

    const [choque] = await servico.detectar(alvo());

    expect(choque.segmentosEmComum).toEqual([
      {
        cursoId: 'uuid-ds',
        curso: 'Desenvolvimento de Sistemas',
        serie: Serie.TERCEIRO,
        turno: Turno.TARDE,
      },
    ]);
  });

  it('conta os alunos que estão nos dois públicos ao mesmo tempo', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findMany.mockResolvedValue([
      publicado('a', { segmentos: [{ cursoId: null, serie: null, turno: Turno.TARDE }] }),
    ]);

    await servico.detectar(alvo());

    const { where } = (
      prisma.perfilAluno.count.mock.calls[0] as [{ where: { AND: unknown[] } }]
    )[0];
    expect(where.AND).toHaveLength(2);
    expect(where.AND[0]).toMatchObject({
      anoLetivo: 2026,
      OR: [{ serie: Serie.TERCEIRO, turno: Turno.TARDE }],
    });
    expect(where.AND[1]).toMatchObject({
      anoLetivo: 2026,
      OR: [{ turno: Turno.TARDE }],
    });
  });
});

describe('ConflitoService.detectarNovos', () => {
  it('tira os pares que já têm conflito em aberto, nas duas ordens', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findMany.mockResolvedValue([
      publicado('a'),
      publicado('b'),
      publicado('c'),
    ]);
    prisma.conflito.findMany.mockResolvedValue([
      { comunicadoAId: 'a', comunicadoBId: ALVO },
      { comunicadoAId: ALVO, comunicadoBId: 'b' },
    ]);

    const novos = await servico.detectarNovos(alvo());

    expect(novos.map((novo) => novo.comunicadoId)).toEqual(['c']);
    expect(prisma.conflito.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          // RESOLVIDO fica de fora: par que volta a se sobrepor é novo.
          status: {
            in: [StatusConflito.PENDENTE, StatusConflito.CONVIVENCIA_AUTORIZADA],
          },
          OR: [
            { comunicadoAId: ALVO, comunicadoBId: { in: ['a', 'b', 'c'] } },
            { comunicadoBId: ALVO, comunicadoAId: { in: ['a', 'b', 'c'] } },
          ],
        },
      }),
    );
  });
});

describe('ConflitoService.exigirConfirmacao', () => {
  it('sem conflito, devolve vazio e não lança (passo 4a)', async () => {
    const { servico } = montar();

    await expect(servico.exigirConfirmacao(alvo(), [])).resolves.toEqual([]);
  });

  it('conflito não confirmado é 409 com os detalhes (passo 4b)', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findMany.mockResolvedValue([publicado('a')]);

    const erro = await servico.exigirConfirmacao(alvo(), []).catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(ConflitoDeAgenda);
    expect((erro as ConflitoDeAgenda).message).toBe(
      '1 comunicado já ocupa esse horário para parte do público.',
    );
    expect((erro as ConflitoDeAgenda).detalhes).toMatchObject({
      conflitos: [{ comunicadoId: 'a', minutosSobrepostos: 60 }],
    });
  });

  it('confirmação parcial devolve no 409 só os que faltaram', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findMany.mockResolvedValue([
      publicado('a'),
      publicado('b'),
      publicado('c'),
    ]);

    const erro = await servico
      .exigirConfirmacao(alvo(), ['b'])
      .catch((e: unknown) => e);

    expect((erro as ConflitoDeAgenda).message).toBe(
      '2 comunicados já ocupam esse horário para parte do público.',
    );
    expect(
      (
        (erro as ConflitoDeAgenda).detalhes as { conflitos: ConflitoPotencial[] }
      ).conflitos.map((c) => c.comunicadoId),
    ).toEqual(['a', 'c']);
  });

  it('com todos confirmados, devolve os conflitos a registrar (passo 4c)', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findMany.mockResolvedValue([publicado('a'), publicado('b')]);

    const confirmados = await servico.exigirConfirmacao(alvo(), ['b', 'a', 'sobra']);

    expect(confirmados.map((c) => c.comunicadoId)).toEqual(['a', 'b']);
  });
});

describe('ConflitoService.registrar', () => {
  it('cria PENDENTE com A = o que já estava publicado e B = o alvo', async () => {
    const { servico } = montar();
    const tx = clienteFalso();

    await servico.registrar(ALVO, [potencial('a')], comoTx(tx));

    expect(tx.conflito.create).toHaveBeenCalledWith({
      data: {
        comunicadoAId: 'a',
        comunicadoBId: ALVO,
        status: StatusConflito.PENDENTE,
        alunosAfetados: 87,
        detectadoEm: AGORA,
      },
    });
  });

  it('par que já teve conflito reaproveita a linha, de volta a PENDENTE', async () => {
    const { servico } = montar();
    const tx = clienteFalso();
    tx.conflito.findFirst.mockResolvedValue({ id: 'uuid-conflito' });

    await servico.registrar(ALVO, [potencial('a')], comoTx(tx));

    expect(tx.conflito.create).not.toHaveBeenCalled();
    expect(tx.conflito.update).toHaveBeenCalledWith({
      where: { id: 'uuid-conflito' },
      data: {
        status: StatusConflito.PENDENTE,
        alunosAfetados: 87,
        detectadoEm: AGORA,
        resolvidoEm: null,
        resolvidoPorId: null,
        observacao: null,
      },
    });
  });
});

describe('ConflitoService.reavaliar', () => {
  const lado = (extra: Record<string, unknown> = {}) => ({
    status: StatusComunicado.PUBLICADO,
    deletadoEm: null,
    anoLetivo: 2026,
    inicioEvento: as('14:00'),
    fimEvento: as('16:00'),
    segmentos: [TERCEIRO_TARDE],
    ...extra,
  });

  const conflito = (
    status: StatusConflito,
    a: Record<string, unknown> = {},
    b: Record<string, unknown> = {},
  ) => ({
    id: 'uuid-conflito',
    status,
    alunosAfetados: 87,
    comunicadoA: lado(a),
    comunicadoB: lado(b),
  });

  const RESOLUCAO = {
    where: { id: 'uuid-conflito' },
    data: {
      status: StatusConflito.RESOLVIDO,
      resolvidoEm: AGORA,
      resolvidoPorId: ATOR,
    },
  };

  it.each([
    ['o horário deixou de bater', { inicioEvento: as('16:00'), fimEvento: as('18:00') }],
    ['o público deixou de cruzar', { segmentos: [PRIMEIRO_MANHA] }],
    ['um deles perdeu o evento', { inicioEvento: null, fimEvento: null }],
    ['um deles foi despublicado', { status: StatusComunicado.RASCUNHO }],
    ['um deles foi arquivado', { status: StatusComunicado.ARQUIVADO }],
    ['um deles foi excluído', { deletadoEm: AGORA }],
  ])('PENDENTE vira RESOLVIDO quando %s', async (_caso, mudanca) => {
    const { servico } = montar();
    const tx = clienteFalso();
    tx.conflito.findMany.mockResolvedValue([
      conflito(StatusConflito.PENDENTE, {}, mudanca),
    ]);

    const resultado = await servico.reavaliar(ALVO, ATOR, comoTx(tx));

    expect(resultado).toEqual({ resolvidos: 1 });
    expect(tx.conflito.update).toHaveBeenCalledWith(RESOLUCAO);
  });

  it('CONVIVENCIA_AUTORIZADA não é rebaixada quando o par deixa de conflitar', async () => {
    const { servico } = montar();
    const tx = clienteFalso();
    tx.conflito.findMany.mockResolvedValue([
      conflito(StatusConflito.CONVIVENCIA_AUTORIZADA, {}, { segmentos: [PRIMEIRO_MANHA] }),
    ]);

    const resultado = await servico.reavaliar(ALVO, ATOR, comoTx(tx));

    expect(resultado).toEqual({ resolvidos: 0 });
    expect(tx.conflito.update).not.toHaveBeenCalled();
  });

  it.each([StatusConflito.PENDENTE, StatusConflito.CONVIVENCIA_AUTORIZADA])(
    'par %s que continua em conflito só tem alunosAfetados atualizado',
    async (status) => {
      const { servico } = montar();
      const tx = clienteFalso();
      tx.conflito.findMany.mockResolvedValue([conflito(status)]);
      tx.perfilAluno.count.mockResolvedValue(40);

      const resultado = await servico.reavaliar(ALVO, ATOR, comoTx(tx));

      expect(resultado).toEqual({ resolvidos: 0 });
      expect(tx.conflito.update).toHaveBeenCalledWith({
        where: { id: 'uuid-conflito' },
        data: { alunosAfetados: 40 },
      });
    },
  );

  it('sem mudança no alcance, não escreve nada', async () => {
    const { servico } = montar();
    const tx = clienteFalso();
    tx.conflito.findMany.mockResolvedValue([conflito(StatusConflito.PENDENTE)]);

    await servico.reavaliar(ALVO, ATOR, comoTx(tx));

    expect(tx.conflito.update).not.toHaveBeenCalled();
  });

  it('olha só os conflitos em aberto do comunicado, dos dois lados', async () => {
    const { servico } = montar();
    const tx = clienteFalso();

    await servico.reavaliar(ALVO, ATOR, comoTx(tx));

    expect(tx.conflito.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: {
            in: [StatusConflito.PENDENTE, StatusConflito.CONVIVENCIA_AUTORIZADA],
          },
          OR: [{ comunicadoAId: ALVO }, { comunicadoBId: ALVO }],
        },
      }),
    );
  });
});
