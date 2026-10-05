import {
  NivelObrig,
  Prisma,
  Serie,
  StatusComunicado,
  StatusItemAgenda,
  Turno,
} from '@prisma/client';

import { FanOutService } from './fan-out.service';
import { SegmentacaoService } from '../comunicados/segmentacao.service';
import { AnosLetivosService } from '../anos-letivos/anos-letivos.service';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';

const AGORA = new Date('2026-09-01T12:00:00.000Z');

const ALUNO = 'uuid-aluno';
const COMUNICADO = 'uuid-comunicado';

/**
 * Cliente do Prisma de mentira. O fan-out é quase todo tradução de regra para
 * cláusula, então o que interessa testar é a cláusula que ele monta.
 */
function clienteFalso(): {
  itemAgenda: {
    createMany: jest.Mock;
    deleteMany: jest.Mock;
    updateMany: jest.Mock;
  };
  comunicado: { findMany: jest.Mock };
  perfilAluno: { findUnique: jest.Mock };
} {
  return {
    itemAgenda: {
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    comunicado: { findMany: jest.fn().mockResolvedValue([]) },
    perfilAluno: { findUnique: jest.fn().mockResolvedValue(null) },
  };
}

type ClienteFalso = ReturnType<typeof clienteFalso>;

const comoTx = (cliente: ClienteFalso): Prisma.TransactionClient =>
  cliente as unknown as Prisma.TransactionClient;

const relogioParado = { agora: () => AGORA } as RelogioService;

function servico(): FanOutService {
  return new FanOutService(
    {} as PrismaService,
    new SegmentacaoService({} as PrismaService, {} as AnosLetivosService),
    relogioParado,
  );
}

describe('FanOutService.sincronizar', () => {
  it('cria um item CONFIRMADO e automático por aluno do público-alvo', async () => {
    const tx = clienteFalso();
    tx.itemAgenda.createMany.mockResolvedValue({ count: 2 });

    const resultado = await servico().sincronizar(
      { id: COMUNICADO, nivel: NivelObrig.OBRIGATORIO },
      ['a', 'b'],
      comoTx(tx),
    );

    expect(resultado.criados).toBe(2);
    expect(tx.itemAgenda.createMany).toHaveBeenCalledWith({
      data: [
        {
          alunoId: 'a',
          comunicadoId: COMUNICADO,
          status: StatusItemAgenda.CONFIRMADO,
          automatico: true,
        },
        {
          alunoId: 'b',
          comunicadoId: COMUNICADO,
          status: StatusItemAgenda.CONFIRMADO,
          automatico: true,
        },
      ],
      // Republicar não pode duplicar item nem apagar dispensa de quem ficou.
      skipDuplicates: true,
    });
  });

  it('assume como automático o item que o aluno do público já tinha (§5.8.1)', async () => {
    const tx = clienteFalso();

    await servico().sincronizar(
      { id: COMUNICADO, nivel: NivelObrig.OBRIGATORIO },
      ['a', 'b'],
      comoTx(tx),
    );

    // Leitura ou marcação de quando o comunicado ainda não era obrigatório.
    expect(tx.itemAgenda.updateMany).toHaveBeenCalledWith({
      where: {
        comunicadoId: COMUNICADO,
        alunoId: { in: ['a', 'b'] },
        automatico: false,
      },
      data: { automatico: true },
    });
  });

  it('tira da agenda quem saiu do público-alvo, sem tocar no que o aluno marcou', async () => {
    const tx = clienteFalso();

    await servico().sincronizar(
      { id: COMUNICADO, nivel: NivelObrig.OBRIGATORIO },
      ['a'],
      comoTx(tx),
    );

    expect(tx.itemAgenda.deleteMany).toHaveBeenCalledWith({
      where: {
        comunicadoId: COMUNICADO,
        automatico: true,
        alunoId: { notIn: ['a'] },
      },
    });
  });

  it('nível não obrigatório não cria nada e recolhe os automáticos', async () => {
    for (const nivel of [NivelObrig.INFORMATIVO, NivelObrig.OPCIONAL]) {
      const tx = clienteFalso();
      tx.itemAgenda.deleteMany.mockResolvedValue({ count: 3 });

      const resultado = await servico().sincronizar(
        { id: COMUNICADO, nivel },
        ['a', 'b'],
        comoTx(tx),
      );

      expect(resultado).toEqual({ criados: 0, removidos: 3 });
      expect(tx.itemAgenda.createMany).not.toHaveBeenCalled();
      expect(tx.itemAgenda.updateMany).not.toHaveBeenCalled();
      expect(tx.itemAgenda.deleteMany).toHaveBeenCalledWith({
        where: { comunicadoId: COMUNICADO, automatico: true },
      });
    }
  });
});

describe('FanOutService.limpar', () => {
  it('apaga todos os itens do comunicado, automáticos ou não', async () => {
    const tx = clienteFalso();
    tx.itemAgenda.deleteMany.mockResolvedValue({ count: 7 });

    const removidos = await servico().limpar(COMUNICADO, comoTx(tx));

    expect(removidos).toBe(7);
    expect(tx.itemAgenda.deleteMany).toHaveBeenCalledWith({
      where: { comunicadoId: COMUNICADO },
    });
  });
});

describe('FanOutService.ressincronizarAluno', () => {
  it('tira o que era da turma antiga e traz o da nova, dentro do ano', async () => {
    const tx = clienteFalso();
    tx.perfilAluno.findUnique.mockResolvedValue({
      cursoId: 'uuid-ds',
      serie: Serie.PRIMEIRO,
      turno: Turno.MANHA,
    });
    tx.comunicado.findMany.mockResolvedValue([{ id: COMUNICADO }]);
    tx.itemAgenda.deleteMany.mockResolvedValue({ count: 2 });
    tx.itemAgenda.createMany.mockResolvedValue({ count: 1 });

    const resultado = await servico().ressincronizarAluno(
      ALUNO,
      2026,
      comoTx(tx),
    );

    expect(resultado).toEqual({ criados: 1, removidos: 2 });
    expect(tx.itemAgenda.deleteMany).toHaveBeenCalledWith({
      where: {
        alunoId: ALUNO,
        automatico: true,
        // Matrícula de ano anterior é histórico e fica intocada.
        comunicado: { anoLetivo: 2026 },
        comunicadoId: { notIn: [COMUNICADO] },
      },
    });
  });

  it('sem matrícula no ano, não apaga agenda nenhuma', async () => {
    const tx = clienteFalso();

    const resultado = await servico().ressincronizarAluno(
      ALUNO,
      2026,
      comoTx(tx),
    );

    expect(resultado).toEqual({ criados: 0, removidos: 0 });
    expect(tx.itemAgenda.deleteMany).not.toHaveBeenCalled();
  });
});

describe('FanOutService.replicarObrigatoriosVigentes', () => {
  it('sem matrícula no ano, não há o que replicar', async () => {
    const tx = clienteFalso();

    const criados = await servico().replicarObrigatoriosVigentes(
      ALUNO,
      2026,
      comoTx(tx),
    );

    expect(criados).toBe(0);
    expect(tx.comunicado.findMany).not.toHaveBeenCalled();
    expect(tx.itemAgenda.createMany).not.toHaveBeenCalled();
  });

  it('busca só obrigatórios publicados, vigentes e do segmento do aluno', async () => {
    const tx = clienteFalso();
    tx.perfilAluno.findUnique.mockResolvedValue({
      cursoId: 'uuid-ds',
      serie: Serie.PRIMEIRO,
      turno: Turno.MANHA,
    });
    tx.comunicado.findMany.mockResolvedValue([{ id: COMUNICADO }]);
    tx.itemAgenda.createMany.mockResolvedValue({ count: 1 });

    const criados = await servico().replicarObrigatoriosVigentes(
      ALUNO,
      2026,
      comoTx(tx),
    );

    expect(criados).toBe(1);
    expect(tx.comunicado.findMany).toHaveBeenCalledWith({
      where: {
        status: StatusComunicado.PUBLICADO,
        deletadoEm: null,
        nivel: NivelObrig.OBRIGATORIO,
        anoLetivo: 2026,
        fimExibicao: { gte: AGORA },
        segmentos: {
          some: {
            AND: [
              { OR: [{ cursoId: null }, { cursoId: 'uuid-ds' }] },
              { OR: [{ serie: null }, { serie: Serie.PRIMEIRO }] },
              { OR: [{ turno: null }, { turno: Turno.MANHA }] },
            ],
          },
        },
      },
      select: { id: true },
    });
    expect(tx.itemAgenda.createMany).toHaveBeenCalledWith({
      data: [
        {
          alunoId: ALUNO,
          comunicadoId: COMUNICADO,
          status: StatusItemAgenda.CONFIRMADO,
          automatico: true,
        },
      ],
      skipDuplicates: true,
    });
    expect(tx.itemAgenda.updateMany).toHaveBeenCalledWith({
      where: {
        alunoId: ALUNO,
        comunicadoId: { in: [COMUNICADO] },
        automatico: false,
      },
      data: { automatico: true },
    });
  });
});
