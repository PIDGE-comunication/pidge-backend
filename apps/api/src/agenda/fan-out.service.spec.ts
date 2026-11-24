import {
  NivelObrig,
  Prisma,
  Serie,
  StatusComunicado,
  StatusItemAgenda,
  Turno,
} from '@prisma/client';

import { ComunicadoDoFanOut, FanOutService } from './fan-out.service';
import { SegmentacaoService } from '../comunicados/segmentacao.service';
import { AnosLetivosService } from '../anos-letivos/anos-letivos.service';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';
import { NotificacoesService } from '../notificacoes/notificacoes.service';

const AGORA = new Date('2026-09-01T12:00:00.000Z');
const AMANHA = new Date('2026-09-02T12:00:00.000Z');
const ONTEM = new Date('2026-08-31T12:00:00.000Z');

const ALUNO = 'uuid-aluno';
const COMUNICADO = 'uuid-comunicado';

const OBRIGATORIO: ComunicadoDoFanOut = {
  id: COMUNICADO,
  nivel: NivelObrig.OBRIGATORIO,
  titulo: 'Simulado',
  fimEvento: AMANHA,
};

/** O filtro de "o aluno fez alguma coisa com o item" (§5.8.3). */
const COM_INTERACAO = {
  OR: [
    { lidoEm: { not: null } },
    { marcadoEm: { not: null } },
    { status: StatusItemAgenda.DISPENSADO },
  ],
};

/**
 * Cliente do Prisma de mentira. O fan-out é quase todo tradução de regra para
 * cláusula, então o que interessa testar é a cláusula que ele monta.
 */
function clienteFalso() {
  return {
    itemAgenda: {
      findMany: jest.fn().mockResolvedValue([]),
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

function montar(): { servico: FanOutService; notificar: jest.Mock } {
  const notificar = jest.fn().mockResolvedValue(0);
  const servico = new FanOutService(
    {} as PrismaService,
    new SegmentacaoService({} as PrismaService, {} as AnosLetivosService),
    { notificar } as unknown as NotificacoesService,
    relogioParado,
  );
  return { servico, notificar };
}

describe('FanOutService.sincronizar — obrigatório', () => {
  it('cria o item CONFIRMADO automático de cada aluno, sem duplicar', async () => {
    const tx = clienteFalso();
    tx.itemAgenda.createMany.mockResolvedValue({ count: 2 });

    const resultado = await montar().servico.sincronizar(
      OBRIGATORIO,
      ['a1', 'a2'],
      comoTx(tx),
    );

    expect(resultado.criados).toBe(2);
    expect(tx.itemAgenda.createMany).toHaveBeenCalledWith({
      data: ['a1', 'a2'].map((alunoId) => ({
        alunoId,
        comunicadoId: COMUNICADO,
        status: StatusItemAgenda.CONFIRMADO,
        automatico: true,
      })),
      skipDuplicates: true,
    });
  });

  it('assume a linha que o aluno já tinha (leitura ou marcação de opcional)', async () => {
    const tx = clienteFalso();

    await montar().servico.sincronizar(OBRIGATORIO, ['a1'], comoTx(tx));

    expect(tx.itemAgenda.updateMany).toHaveBeenCalledWith({
      where: { comunicadoId: COMUNICADO, alunoId: { in: ['a1'] }, automatico: false },
      data: { automatico: true },
    });
  });

  it('avisa só quem ganhou o item agora', async () => {
    const tx = clienteFalso();
    tx.itemAgenda.findMany.mockResolvedValue([{ alunoId: 'a1' }]);
    const { servico, notificar } = montar();

    await servico.sincronizar(OBRIGATORIO, ['a1', 'a2'], comoTx(tx));

    expect(notificar).toHaveBeenCalledWith(
      ['a2'],
      expect.objectContaining({
        tipo: 'COMUNICADO_OBRIGATORIO',
        entidade: 'Comunicado',
        entidadeId: COMUNICADO,
        linkRelativo: `/comunicados/${COMUNICADO}`,
      }),
      tx,
    );
  });

  it('não avisa de evento que já terminou', async () => {
    const tx = clienteFalso();
    const { servico, notificar } = montar();

    await servico.sincronizar({ ...OBRIGATORIO, fimEvento: ONTEM }, ['a1'], comoTx(tx));

    expect(notificar).not.toHaveBeenCalled();
  });

  it('quem saiu do público: com interação vira registro, sem interação é apagado', async () => {
    const tx = clienteFalso();
    tx.itemAgenda.updateMany.mockResolvedValueOnce({ count: 0 }); // assumir
    tx.itemAgenda.updateMany.mockResolvedValueOnce({ count: 1 }); // preservar
    tx.itemAgenda.deleteMany.mockResolvedValue({ count: 2 });

    const resultado = await montar().servico.sincronizar(OBRIGATORIO, ['a1'], comoTx(tx));

    const saiu = { comunicadoId: COMUNICADO, alunoId: { notIn: ['a1'] }, automatico: true };
    expect(tx.itemAgenda.updateMany).toHaveBeenLastCalledWith({
      where: { AND: [saiu, COM_INTERACAO] },
      data: { automatico: false, marcadoEm: null },
    });
    expect(tx.itemAgenda.deleteMany).toHaveBeenCalledWith({ where: saiu });
    expect(resultado.removidos).toBe(3);
  });
});

describe('FanOutService.sincronizar — deixou de ser obrigatório', () => {
  it('virou OPCIONAL: sai da agenda, mas quem tinha marcado continua marcado', async () => {
    const tx = clienteFalso();

    await montar().servico.sincronizar(
      { ...OBRIGATORIO, nivel: NivelObrig.OPCIONAL },
      ['a1'],
      comoTx(tx),
    );

    expect(tx.itemAgenda.updateMany).toHaveBeenCalledWith({
      where: { AND: [{ comunicadoId: COMUNICADO, automatico: true }, COM_INTERACAO] },
      data: { automatico: false },
    });
    expect(tx.itemAgenda.deleteMany).toHaveBeenCalledWith({
      where: { comunicadoId: COMUNICADO, automatico: true },
    });
    expect(tx.itemAgenda.createMany).not.toHaveBeenCalled();
  });

  it('virou INFORMATIVO: a marcação também sai, porque informativo não vai para a agenda', async () => {
    const tx = clienteFalso();

    await montar().servico.sincronizar(
      { ...OBRIGATORIO, nivel: NivelObrig.INFORMATIVO },
      ['a1'],
      comoTx(tx),
    );

    expect(tx.itemAgenda.updateMany).toHaveBeenCalledWith({
      where: { AND: [{ comunicadoId: COMUNICADO, automatico: true }, COM_INTERACAO] },
      data: { automatico: false, marcadoEm: null },
    });
  });
});

describe('FanOutService.limpar', () => {
  it('apaga todos os itens do comunicado, automáticos ou não', async () => {
    const tx = clienteFalso();
    tx.itemAgenda.deleteMany.mockResolvedValue({ count: 7 });

    const removidos = await montar().servico.limpar(COMUNICADO, comoTx(tx));

    expect(removidos).toBe(7);
    expect(tx.itemAgenda.deleteMany).toHaveBeenCalledWith({
      where: { comunicadoId: COMUNICADO },
    });
  });
});

describe('FanOutService.ressincronizarAluno', () => {
  const matriculaDs1m = {
    cursoId: 'uuid-ds',
    serie: Serie.PRIMEIRO,
    turno: Turno.MANHA,
  };

  it('só tira da agenda o que ainda está em exibição: encerrado é histórico', async () => {
    const tx = clienteFalso();
    tx.perfilAluno.findUnique.mockResolvedValue(matriculaDs1m);
    tx.comunicado.findMany.mockResolvedValue([OBRIGATORIO]);
    tx.itemAgenda.deleteMany.mockResolvedValue({ count: 2 });
    tx.itemAgenda.createMany.mockResolvedValue({ count: 1 });

    const resultado = await montar().servico.ressincronizarAluno(ALUNO, 2026, comoTx(tx));

    const daTurmaAntiga = {
      alunoId: ALUNO,
      comunicadoId: { notIn: [COMUNICADO] },
      comunicado: {
        anoLetivo: 2026,
        status: StatusComunicado.PUBLICADO,
        deletadoEm: null,
        fimExibicao: { gte: AGORA },
      },
      automatico: true,
    };
    expect(tx.itemAgenda.updateMany).toHaveBeenCalledWith({
      where: { AND: [daTurmaAntiga, COM_INTERACAO] },
      data: { automatico: false, marcadoEm: null },
    });
    expect(tx.itemAgenda.deleteMany).toHaveBeenCalledWith({ where: daTurmaAntiga });
    expect(resultado).toEqual({ criados: 1, removidos: 2 });
  });

  it('sem matrícula no ano, não mexe em nada', async () => {
    const tx = clienteFalso();

    const resultado = await montar().servico.ressincronizarAluno(ALUNO, 2026, comoTx(tx));

    expect(resultado).toEqual({ criados: 0, removidos: 0 });
    expect(tx.itemAgenda.deleteMany).not.toHaveBeenCalled();
    expect(tx.itemAgenda.updateMany).not.toHaveBeenCalled();
  });

  it('avisa o obrigatório que o aluno ganhou com a troca de turma', async () => {
    const tx = clienteFalso();
    tx.perfilAluno.findUnique.mockResolvedValue(matriculaDs1m);
    tx.comunicado.findMany.mockResolvedValue([OBRIGATORIO]);
    const { servico, notificar } = montar();

    await servico.ressincronizarAluno(ALUNO, 2026, comoTx(tx));

    expect(notificar).toHaveBeenCalledWith(
      [ALUNO],
      expect.objectContaining({ tipo: 'COMUNICADO_OBRIGATORIO', entidadeId: COMUNICADO }),
      tx,
    );
  });
});

describe('FanOutService.replicarObrigatoriosVigentes', () => {
  it('sem matrícula no ano, não há o que replicar', async () => {
    const tx = clienteFalso();

    const criados = await montar().servico.replicarObrigatoriosVigentes(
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
    tx.comunicado.findMany.mockResolvedValue([OBRIGATORIO]);
    tx.itemAgenda.createMany.mockResolvedValue({ count: 1 });

    const criados = await montar().servico.replicarObrigatoriosVigentes(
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
      select: { id: true, nivel: true, titulo: true, fimEvento: true },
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
  });

  it('quem já tinha o item automático não é avisado de novo', async () => {
    const tx = clienteFalso();
    tx.perfilAluno.findUnique.mockResolvedValue({
      cursoId: 'uuid-ds',
      serie: Serie.PRIMEIRO,
      turno: Turno.MANHA,
    });
    tx.comunicado.findMany.mockResolvedValue([OBRIGATORIO]);
    tx.itemAgenda.findMany.mockResolvedValue([{ comunicadoId: COMUNICADO }]);
    const { servico, notificar } = montar();

    await servico.replicarObrigatoriosVigentes(ALUNO, 2026, comoTx(tx));

    expect(notificar).not.toHaveBeenCalled();
  });
});
