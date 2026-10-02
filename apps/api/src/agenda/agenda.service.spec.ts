import {
  NivelObrig,
  Papel,
  StatusComunicado,
  StatusItemAgenda,
} from '@prisma/client';

import { AgendaService } from './agenda.service';
import { ListarAgendaDto } from './dto/listar-agenda.dto';
import { ESTA_NA_AGENDA } from './tipos';
import type { UsuarioAutenticado } from '../auth/tipos';
import {
  ComunicadoNaoEncontrado,
  DispensaNaoPermitida,
  JustificativaObrigatoria,
  NivelIncompativel,
  SemPermissao,
} from '../comum/erros/erros-de-dominio';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';
import { ComunicadoPolicyService } from '../comunicados/comunicado-policy.service';

const AGORA = new Date('2026-09-01T12:00:00.000Z');
const COMUNICADO = 'uuid-comunicado';

const ALUNO: UsuarioAutenticado = {
  id: 'uuid-aluno',
  nome: 'Aluna de Teste',
  email: null,
  matricula: '2026001',
  papel: Papel.ALUNO,
  precisaTrocarSenha: false,
};

const CHAVE = {
  alunoId_comunicadoId: { alunoId: ALUNO.id, comunicadoId: COMUNICADO },
};

function comunicado(
  nivel: NivelObrig,
  extra: { inicioEvento?: Date | null } = {},
): Record<string, unknown> {
  return {
    autorId: 'uuid-autor',
    status: StatusComunicado.PUBLICADO,
    nivel,
    inicioExibicao: new Date('2026-08-01T00:00:00.000Z'),
    fimExibicao: new Date('2026-10-01T00:00:00.000Z'),
    inicioEvento: new Date('2026-09-14T16:00:00.000Z'),
    segmentos: [{ cursoId: null, serie: null, turno: null }],
    ...extra,
  };
}

/** Prisma de mentira: o que interessa é a cláusula que o service monta. */
function prismaFalso(): {
  $transaction: jest.Mock;
  comunicado: { findFirst: jest.Mock };
  itemAgenda: {
    findMany: jest.Mock;
    findUnique: jest.Mock;
    count: jest.Mock;
    upsert: jest.Mock;
    updateMany: jest.Mock;
  };
} {
  return {
    $transaction: jest.fn((consultas: Promise<unknown>[]) =>
      Promise.all(consultas),
    ),
    comunicado: { findFirst: jest.fn().mockResolvedValue(null) },
    itemAgenda: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
      upsert: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  };
}

function montar(): {
  servico: AgendaService;
  prisma: ReturnType<typeof prismaFalso>;
  politica: { garantirPodeVer: jest.Mock };
} {
  const prisma = prismaFalso();
  const politica = { garantirPodeVer: jest.fn().mockResolvedValue(undefined) };

  const servico = new AgendaService(
    prisma as unknown as PrismaService,
    politica as unknown as ComunicadoPolicyService,
    { agora: () => AGORA } as RelogioService,
  );

  return { servico, prisma, politica };
}

function filtros(extra: Partial<ListarAgendaDto> = {}): ListarAgendaDto {
  return Object.assign(new ListarAgendaDto(), extra);
}

describe('AgendaService.listar', () => {
  it('filtra pela regra da §5.8.1 e, por padrão, só CONFIRMADO', async () => {
    const { servico, prisma } = montar();

    await servico.listar(ALUNO.id, filtros());

    const { where } = prisma.itemAgenda.findMany.mock.calls[0][0];
    expect(where).toEqual({
      alunoId: ALUNO.id,
      AND: [ESTA_NA_AGENDA],
      comunicado: { deletadoEm: null },
      status: StatusItemAgenda.CONFIRMADO,
    });
    expect(ESTA_NA_AGENDA).toEqual({
      OR: [{ automatico: true }, { marcadoEm: { not: null } }],
    });
  });

  it('incluirDispensados tira o filtro de status', async () => {
    const { servico, prisma } = montar();

    await servico.listar(ALUNO.id, filtros({ incluirDispensados: true }));

    const { where } = prisma.itemAgenda.findMany.mock.calls[0][0];
    expect(where).not.toHaveProperty('status');
  });

  it('de/ate recortam por sobreposição com a janela do evento', async () => {
    const { servico, prisma } = montar();
    const de = new Date('2026-09-01T03:00:00.000Z');
    const ate = new Date('2026-10-01T02:59:59.000Z');

    await servico.listar(ALUNO.id, filtros({ de, ate }));

    const { where } = prisma.itemAgenda.findMany.mock.calls[0][0];
    expect(where.comunicado).toEqual({
      deletadoEm: null,
      fimEvento: { gte: de },
      inicioEvento: { lte: ate },
    });
  });

  it('visao não muda a consulta', async () => {
    const { servico, prisma } = montar();

    await servico.listar(ALUNO.id, filtros());
    await servico.listar(ALUNO.id, filtros({ visao: 'semana' }));

    const [semVisao, comVisao] = prisma.itemAgenda.findMany.mock.calls;
    expect(comVisao[0]).toEqual(semVisao[0]);
  });

  it('ordena pelo início do evento e devolve o envelope da §4', async () => {
    const { servico, prisma } = montar();
    prisma.itemAgenda.count.mockResolvedValue(45);

    const resposta = await servico.listar(
      ALUNO.id,
      filtros({ page: 2, limite: 20 }),
    );

    const consulta = prisma.itemAgenda.findMany.mock.calls[0][0];
    expect(consulta.orderBy[0]).toEqual({ comunicado: { inicioEvento: 'asc' } });
    expect(consulta.skip).toBe(20);
    expect(resposta.meta).toEqual({
      page: 2,
      limite: 20,
      total: 45,
      totalPaginas: 3,
    });
  });
});

describe('AgendaService.proximos', () => {
  it('traz 5 confirmados cujo evento ainda não terminou', async () => {
    const { servico, prisma } = montar();

    await servico.proximos(ALUNO.id);

    const consulta = prisma.itemAgenda.findMany.mock.calls[0][0];
    expect(consulta.take).toBe(5);
    expect(consulta.where).toEqual({
      alunoId: ALUNO.id,
      AND: [ESTA_NA_AGENDA],
      status: StatusItemAgenda.CONFIRMADO,
      comunicado: { deletadoEm: null, fimEvento: { gte: AGORA } },
    });
  });
});

describe('AgendaService.exportarIcs', () => {
  it('só consulta CONFIRMADO, na agenda e com evento', async () => {
    const { servico, prisma } = montar();

    await servico.exportarIcs(ALUNO.id);

    expect(prisma.itemAgenda.findMany.mock.calls[0][0].where).toEqual({
      alunoId: ALUNO.id,
      AND: [ESTA_NA_AGENDA],
      status: StatusItemAgenda.CONFIRMADO,
      comunicado: { deletadoEm: null, inicioEvento: { not: null } },
    });
  });

  it('o UID vem do comunicado e não muda de uma chamada para a outra', async () => {
    const { servico, prisma } = montar();
    prisma.itemAgenda.findMany.mockResolvedValue([
      {
        comunicado: {
          id: COMUNICADO,
          titulo: 'Simulado',
          inicioEvento: new Date('2026-09-14T16:00:00.000Z'),
          fimEvento: new Date('2026-09-14T20:00:00.000Z'),
          local: null,
        },
      },
    ]);

    const primeira = await servico.exportarIcs(ALUNO.id);
    const segunda = await servico.exportarIcs(ALUNO.id);

    expect(primeira).toContain(`UID:${COMUNICADO}@pidge\r\n`);
    expect(segunda).toBe(primeira);
  });
});

describe('AgendaService — checagem comum às rotas de escrita', () => {
  it('404 quando o comunicado não existe ou foi excluído', async () => {
    const { servico, prisma } = montar();

    await expect(servico.marcar(COMUNICADO, ALUNO)).rejects.toBeInstanceOf(
      ComunicadoNaoEncontrado,
    );
    expect(prisma.comunicado.findFirst.mock.calls[0][0].where).toEqual({
      id: COMUNICADO,
      deletadoEm: null,
    });
  });

  it.each([
    ['marcar', (s: AgendaService) => s.marcar(COMUNICADO, ALUNO)],
    ['desmarcar', (s: AgendaService) => s.desmarcar(COMUNICADO, ALUNO)],
    [
      'dispensar',
      (s: AgendaService) =>
        s.dispensar(COMUNICADO, { justificativa: 'Consulta médica.' }, ALUNO),
    ],
    [
      'cancelarDispensa',
      (s: AgendaService) => s.cancelarDispensa(COMUNICADO, ALUNO),
    ],
    [
      'registrarLeitura',
      (s: AgendaService) => s.registrarLeitura(COMUNICADO, ALUNO),
    ],
  ])('%s não age sobre comunicado que o aluno não pode abrir', async (_, agir) => {
    const { servico, prisma, politica } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(
      comunicado(NivelObrig.OBRIGATORIO),
    );
    politica.garantirPodeVer.mockRejectedValue(new SemPermissao());

    await expect(agir(servico)).rejects.toBeInstanceOf(SemPermissao);
    expect(prisma.itemAgenda.upsert).not.toHaveBeenCalled();
    expect(prisma.itemAgenda.updateMany).not.toHaveBeenCalled();
  });
});

describe('AgendaService.marcar', () => {
  it.each([NivelObrig.INFORMATIVO, NivelObrig.OBRIGATORIO])(
    'recusa %s com NIVEL_INCOMPATIVEL',
    async (nivel) => {
      const { servico, prisma } = montar();
      prisma.comunicado.findFirst.mockResolvedValue(comunicado(nivel));

      await expect(servico.marcar(COMUNICADO, ALUNO)).rejects.toBeInstanceOf(
        NivelIncompativel,
      );
      expect(prisma.itemAgenda.upsert).not.toHaveBeenCalled();
    },
  );

  it('recusa OPCIONAL sem evento (§2.1)', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(
      comunicado(NivelObrig.OPCIONAL, { inicioEvento: null }),
    );

    await expect(servico.marcar(COMUNICADO, ALUNO)).rejects.toBeInstanceOf(
      NivelIncompativel,
    );
  });

  it('cria o item não automático com marcadoEm, ou marca o que já existia', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(
      comunicado(NivelObrig.OPCIONAL),
    );

    await servico.marcar(COMUNICADO, ALUNO);

    expect(prisma.itemAgenda.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: CHAVE,
        create: {
          alunoId: ALUNO.id,
          comunicadoId: COMUNICADO,
          automatico: false,
          marcadoEm: AGORA,
        },
        // Só a marcação: o lidoEm de quem já tinha lido fica intacto.
        update: { marcadoEm: AGORA },
      }),
    );
  });

  it('é idempotente: já marcado, devolve o item sem escrever', async () => {
    const { servico, prisma } = montar();
    const marcado = { id: 'uuid-item', marcadoEm: new Date('2026-08-20') };
    prisma.comunicado.findFirst.mockResolvedValue(
      comunicado(NivelObrig.OPCIONAL),
    );
    prisma.itemAgenda.findUnique.mockResolvedValue(marcado);

    await expect(servico.marcar(COMUNICADO, ALUNO)).resolves.toBe(marcado);
    expect(prisma.itemAgenda.upsert).not.toHaveBeenCalled();
  });
});

describe('AgendaService.desmarcar', () => {
  it('OBRIGATORIO responde DISPENSA_NAO_PERMITIDA (§6.4)', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(
      comunicado(NivelObrig.OBRIGATORIO),
    );

    await expect(servico.desmarcar(COMUNICADO, ALUNO)).rejects.toBeInstanceOf(
      DispensaNaoPermitida,
    );
    expect(prisma.itemAgenda.updateMany).not.toHaveBeenCalled();
  });

  it('zera marcadoEm sem apagar a linha', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(
      comunicado(NivelObrig.OPCIONAL),
    );

    await servico.desmarcar(COMUNICADO, ALUNO);

    expect(prisma.itemAgenda.updateMany).toHaveBeenCalledWith({
      where: { alunoId: ALUNO.id, comunicadoId: COMUNICADO, automatico: false },
      data: { marcadoEm: null },
    });
  });
});

describe('AgendaService.dispensar', () => {
  it.each([NivelObrig.INFORMATIVO, NivelObrig.OPCIONAL])(
    'recusa %s com NIVEL_INCOMPATIVEL',
    async (nivel) => {
      const { servico, prisma } = montar();
      prisma.comunicado.findFirst.mockResolvedValue(comunicado(nivel));

      await expect(
        servico.dispensar(
          COMUNICADO,
          { justificativa: 'Consulta médica.' },
          ALUNO,
        ),
      ).rejects.toBeInstanceOf(NivelIncompativel);
    },
  );

  it.each([
    ['ausente', undefined],
    ['vazia', ''],
    ['com 9 caracteres', '123456789'],
    ['com 10 caracteres só contando os espaços', '  1234567 '],
  ])('recusa justificativa %s', async (_, justificativa) => {
    const { servico, prisma } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(
      comunicado(NivelObrig.OBRIGATORIO),
    );

    await expect(
      servico.dispensar(COMUNICADO, { justificativa }, ALUNO),
    ).rejects.toBeInstanceOf(JustificativaObrigatoria);
    expect(prisma.itemAgenda.upsert).not.toHaveBeenCalled();
  });

  it('muda o status para DISPENSADO sem tirar o item da agenda', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(
      comunicado(NivelObrig.OBRIGATORIO),
    );

    await servico.dispensar(
      COMUNICADO,
      { justificativa: '  1234567890 ' },
      ALUNO,
    );

    const dispensa = {
      status: StatusItemAgenda.DISPENSADO,
      justificativa: '1234567890',
      dispensadoEm: AGORA,
    };
    expect(prisma.itemAgenda.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: CHAVE,
        update: dispensa,
        create: {
          alunoId: ALUNO.id,
          comunicadoId: COMUNICADO,
          automatico: true,
          ...dispensa,
        },
      }),
    );
  });
});

describe('AgendaService.cancelarDispensa', () => {
  it('volta a CONFIRMADO e limpa a justificativa, só de quem estava dispensado', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(
      comunicado(NivelObrig.OBRIGATORIO),
    );

    await servico.cancelarDispensa(COMUNICADO, ALUNO);

    expect(prisma.itemAgenda.updateMany).toHaveBeenCalledWith({
      where: {
        alunoId: ALUNO.id,
        comunicadoId: COMUNICADO,
        status: StatusItemAgenda.DISPENSADO,
      },
      data: {
        status: StatusItemAgenda.CONFIRMADO,
        justificativa: null,
        dispensadoEm: null,
      },
    });
  });
});

describe('AgendaService.registrarLeitura', () => {
  it('cria o item de INFORMATIVO fora da agenda: sem marcadoEm e não automático', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(
      comunicado(NivelObrig.INFORMATIVO, { inicioEvento: null }),
    );

    await servico.registrarLeitura(COMUNICADO, ALUNO);

    expect(prisma.itemAgenda.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: CHAVE,
        create: {
          alunoId: ALUNO.id,
          comunicadoId: COMUNICADO,
          automatico: false,
          lidoEm: AGORA,
        },
        update: { lidoEm: AGORA },
      }),
    );
  });

  it('vale a primeira leitura: reler não muda a data', async () => {
    const { servico, prisma } = montar();
    const lido = { id: 'uuid-item', lidoEm: new Date('2026-08-20') };
    prisma.comunicado.findFirst.mockResolvedValue(
      comunicado(NivelObrig.OBRIGATORIO),
    );
    prisma.itemAgenda.findUnique.mockResolvedValue(lido);

    await expect(servico.registrarLeitura(COMUNICADO, ALUNO)).resolves.toBe(
      lido,
    );
    expect(prisma.itemAgenda.upsert).not.toHaveBeenCalled();
  });

  it('OBRIGATORIO sem item nasce automático, para não ficar fora da agenda', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(
      comunicado(NivelObrig.OBRIGATORIO),
    );

    await servico.registrarLeitura(COMUNICADO, ALUNO);

    expect(prisma.itemAgenda.upsert.mock.calls[0][0].create.automatico).toBe(
      true,
    );
  });
});
