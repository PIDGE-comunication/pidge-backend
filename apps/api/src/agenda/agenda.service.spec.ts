import {
  NivelObrig,
  Papel,
  StatusComunicado,
  StatusItemAgenda,
} from '@prisma/client';

import { AgendaService } from './agenda.service';
import { ListarAgendaDto } from './dto/listar-agenda.dto';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioAutenticado } from '../auth/tipos';
import { ComunicadoPolicyService } from '../comunicados/comunicado-policy.service';
import {
  ComunicadoNaoEncontrado,
  DispensaNaoPermitida,
  JustificativaObrigatoria,
  NivelIncompativel,
  SemPermissao,
} from '../comum/erros/erros-de-dominio';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';
import { NotificacoesService } from '../notificacoes/notificacoes.service';

const AGORA = new Date('2026-09-01T12:00:00.000Z');
const ANTES = new Date('2026-08-20T09:00:00.000Z');

const COMUNICADO = 'uuid-comunicado';

const ALUNO: UsuarioAutenticado = {
  id: 'uuid-aluno',
  nome: 'Aluno',
  email: null,
  matricula: '20260001',
  papel: Papel.ALUNO,
  precisaTrocarSenha: false,
};

const CHAVE = {
  alunoId_comunicadoId: { alunoId: ALUNO.id, comunicadoId: COMUNICADO },
};

const NA_AGENDA = { OR: [{ automatico: true }, { marcadoEm: { not: null } }] };

function comunicado(nivel: NivelObrig, inicioEvento: Date | null = AGORA) {
  return {
    titulo: 'Simulado',
    autorId: 'uuid-autor',
    status: StatusComunicado.PUBLICADO,
    nivel,
    inicioExibicao: ANTES,
    fimExibicao: new Date('2026-12-01T00:00:00.000Z'),
    inicioEvento,
    segmentos: [{ cursoId: null, serie: null, turno: null }],
  };
}

function item(extra: Record<string, unknown> = {}) {
  return {
    id: 'uuid-item',
    status: StatusItemAgenda.CONFIRMADO,
    automatico: false,
    marcadoEm: null,
    justificativa: null,
    dispensadoEm: null,
    lidoEm: null,
    criadoEm: ANTES,
    comunicado: {
      id: COMUNICADO,
      titulo: 'Simulado',
      nivel: NivelObrig.OPCIONAL,
      inicioEvento: AGORA,
      fimEvento: AGORA,
      local: null,
      status: StatusComunicado.PUBLICADO,
      atualizadoEm: ANTES,
    },
    ...extra,
  };
}

function montar(nivel: NivelObrig = NivelObrig.OPCIONAL, inicioEvento?: Date | null) {
  const prisma = {
    comunicado: {
      findFirst: jest.fn().mockResolvedValue(comunicado(nivel, inicioEvento)),
    },
    itemAgenda: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn().mockResolvedValue(null),
      upsert: jest.fn().mockResolvedValue(item()),
      update: jest.fn().mockResolvedValue(item()),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    // A transação recebe o próprio cliente falso: o que interessa aqui é o
    // que foi escrito, não o isolamento.
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(
    (acao: (tx: typeof prisma) => Promise<unknown>) => acao(prisma),
  );

  const politica = {
    garantirPodeVer: jest.fn().mockResolvedValue(undefined),
    garantirPodeAgir: jest.fn().mockResolvedValue(undefined),
  };
  const notificacoes = {
    notificar: jest.fn().mockResolvedValue(1),
    marcarLidasDaEntidade: jest.fn().mockResolvedValue(0),
  };
  const auditoria = { registrar: jest.fn().mockResolvedValue(undefined) };

  const servico = new AgendaService(
    prisma as unknown as PrismaService,
    politica as unknown as ComunicadoPolicyService,
    notificacoes as unknown as NotificacoesService,
    auditoria as unknown as AuditoriaService,
    { agora: () => AGORA } as RelogioService,
  );

  return { servico, prisma, politica, notificacoes, auditoria };
}

describe('AgendaService — leitura da agenda', () => {
  it('lista só o que está na agenda, confirmado e com evento (§5.8.1)', async () => {
    const { servico, prisma } = montar();

    await servico.listar(new ListarAgendaDto(), ALUNO);

    expect(prisma.itemAgenda.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          alunoId: ALUNO.id,
          ...NA_AGENDA,
          status: StatusItemAgenda.CONFIRMADO,
          comunicado: {
            deletadoEm: null,
            inicioEvento: { not: null, lte: undefined },
            fimEvento: { gte: undefined },
          },
        },
        orderBy: [{ comunicado: { inicioEvento: 'asc' } }, { criadoEm: 'asc' }],
      }),
    );
  });

  it('de/ate casam com o evento que cruza o intervalo; incluirDispensados solta o status', async () => {
    const { servico, prisma } = montar();
    const filtros = Object.assign(new ListarAgendaDto(), {
      de: ANTES,
      ate: AGORA,
      incluirDispensados: true,
    });

    await servico.listar(filtros, ALUNO);

    expect(prisma.itemAgenda.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          alunoId: ALUNO.id,
          ...NA_AGENDA,
          comunicado: {
            deletadoEm: null,
            inicioEvento: { not: null, lte: AGORA },
            fimEvento: { gte: ANTES },
          },
        },
      }),
    );
  });

  it('proximos traz 5 confirmados cujo evento ainda não terminou', async () => {
    const { servico, prisma } = montar();

    await servico.proximos(ALUNO);

    expect(prisma.itemAgenda.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          alunoId: ALUNO.id,
          ...NA_AGENDA,
          status: StatusItemAgenda.CONFIRMADO,
          comunicado: {
            deletadoEm: null,
            // Arquivado não é "próximo": arquivar cancela o evento (§5.8.3).
            status: StatusComunicado.PUBLICADO,
            inicioEvento: { not: null },
            fimEvento: { gte: AGORA },
          },
        },
        take: 5,
      }),
    );
  });

  it('o ICS usa o id do item como UID estável', async () => {
    const { servico, prisma } = montar();
    prisma.itemAgenda.findMany.mockResolvedValue([item()]);

    const ics = await servico.exportarIcs(ALUNO);

    expect(ics).toContain('UID:uuid-item@pidge\r\n');
    expect(ics).toContain('DTSTAMP:20260901T120000Z\r\n');
    expect(ics).not.toContain('STATUS:CANCELLED');
  });

  it('arquivado antes do evento sai no ICS como cancelado (§5.8.3)', async () => {
    const { servico, prisma } = montar();
    prisma.itemAgenda.findMany.mockResolvedValue([
      item({
        comunicado: {
          ...item().comunicado,
          status: StatusComunicado.ARQUIVADO,
          inicioEvento: AGORA,
          atualizadoEm: ANTES,
        },
      }),
    ]);

    const ics = await servico.exportarIcs(ALUNO);

    expect(ics).toContain('STATUS:CANCELLED\r\nSEQUENCE:1\r\n');
  });

  it('o item diz se o evento foi cancelado: arquivado antes, sim; depois, não', async () => {
    const { servico, prisma } = montar();
    const arquivado = (atualizadoEm: Date) =>
      item({
        comunicado: {
          ...item().comunicado,
          status: StatusComunicado.ARQUIVADO,
          inicioEvento: AGORA,
          atualizadoEm,
        },
      });
    prisma.itemAgenda.findMany.mockResolvedValue([
      arquivado(ANTES),
      arquivado(new Date('2026-09-02T00:00:00.000Z')),
    ]);

    const [cancelado, aconteceu] = await servico.listar(new ListarAgendaDto(), ALUNO);

    expect(cancelado.comunicado.eventoCancelado).toBe(true);
    expect(aconteceu.comunicado.eventoCancelado).toBe(false);
    // `atualizadoEm` é detalhe de cálculo e não sai na resposta.
    expect(cancelado.comunicado).not.toHaveProperty('atualizadoEm');
  });
});

describe('AgendaService — acesso ao comunicado', () => {
  it('comunicado inexistente é 404, antes de qualquer escrita', async () => {
    const { servico, prisma } = montar();
    prisma.comunicado.findFirst.mockResolvedValue(null);

    await expect(servico.registrarLeitura(COMUNICADO, ALUNO)).rejects.toThrow(
      ComunicadoNaoEncontrado,
    );
    expect(prisma.itemAgenda.upsert).not.toHaveBeenCalled();
  });

  it('marcar, desmarcar e dispensar passam pela política de agir (§5.8.3)', async () => {
    const acoes: Array<(s: AgendaService) => Promise<unknown>> = [
      (s) => s.marcar(COMUNICADO, ALUNO),
      (s) => s.desmarcar(COMUNICADO, ALUNO),
      (s) => s.dispensar(COMUNICADO, { justificativa: 'Consulta médica' }, ALUNO),
      (s) => s.cancelarDispensa(COMUNICADO, ALUNO),
    ];

    for (const acao of acoes) {
      const { servico, prisma, politica } = montar();
      politica.garantirPodeAgir.mockRejectedValue(new SemPermissao());

      await expect(acao(servico)).rejects.toThrow(SemPermissao);
      expect(prisma.itemAgenda.upsert).not.toHaveBeenCalled();
      expect(prisma.itemAgenda.updateMany).not.toHaveBeenCalled();
      expect(politica.garantirPodeVer).not.toHaveBeenCalled();
    }
  });

  it('a leitura passa pela política de ver, que inclui o arquivado da agenda', async () => {
    const { servico, prisma, politica } = montar();
    politica.garantirPodeVer.mockRejectedValue(new SemPermissao());

    await expect(servico.registrarLeitura(COMUNICADO, ALUNO)).rejects.toThrow(
      SemPermissao,
    );
    expect(prisma.itemAgenda.upsert).not.toHaveBeenCalled();
    expect(politica.garantirPodeAgir).not.toHaveBeenCalled();
  });

  it('ler marca como lidas as notificações daquele comunicado', async () => {
    const { servico, notificacoes } = montar();

    await servico.registrarLeitura(COMUNICADO, ALUNO);

    expect(notificacoes.marcarLidasDaEntidade).toHaveBeenCalledWith(
      ALUNO.id,
      'Comunicado',
      COMUNICADO,
    );
  });
});

describe('AgendaService.marcar', () => {
  it('cria o item como não automático, com a data da marcação', async () => {
    const { servico, prisma } = montar();
    prisma.itemAgenda.upsert.mockResolvedValue(item({ marcadoEm: AGORA }));

    const marcado = await servico.marcar(COMUNICADO, ALUNO);

    expect(marcado.marcadoEm).toEqual(AGORA);
    expect(prisma.itemAgenda.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: CHAVE,
        create: {
          alunoId: ALUNO.id,
          comunicadoId: COMUNICADO,
          automatico: false,
          marcadoEm: AGORA,
        },
        update: {},
      }),
    );
    expect(prisma.itemAgenda.update).not.toHaveBeenCalled();
  });

  it('marcar de novo mantém a data da primeira marcação', async () => {
    const { servico, prisma } = montar();
    prisma.itemAgenda.upsert.mockResolvedValue(item({ marcadoEm: ANTES }));

    const marcado = await servico.marcar(COMUNICADO, ALUNO);

    expect(marcado.marcadoEm).toEqual(ANTES);
    expect(prisma.itemAgenda.update).not.toHaveBeenCalled();
  });

  it('registro de leitura que já existia só ganha a marcação', async () => {
    const { servico, prisma } = montar();
    prisma.itemAgenda.upsert.mockResolvedValue(item({ lidoEm: ANTES }));

    await servico.marcar(COMUNICADO, ALUNO);

    expect(prisma.itemAgenda.update).toHaveBeenCalledWith(
      // Marcar também derruba a dispensa antiga de quando o comunicado era
      // obrigatório (§5.8.3); numa linha de leitura pura, é inócuo.
      expect.objectContaining({
        where: CHAVE,
        data: {
          marcadoEm: AGORA,
          status: StatusItemAgenda.CONFIRMADO,
          justificativa: null,
          dispensadoEm: null,
        },
      }),
    );
  });

  it.each([NivelObrig.INFORMATIVO, NivelObrig.OBRIGATORIO])(
    'recusa %s com NIVEL_INCOMPATIVEL',
    async (nivel) => {
      const { servico, prisma } = montar(nivel);

      await expect(servico.marcar(COMUNICADO, ALUNO)).rejects.toThrow(
        NivelIncompativel,
      );
      expect(prisma.itemAgenda.upsert).not.toHaveBeenCalled();
    },
  );

  it('recusa OPCIONAL sem evento (§2.1)', async () => {
    const { servico } = montar(NivelObrig.OPCIONAL, null);

    await expect(servico.marcar(COMUNICADO, ALUNO)).rejects.toThrow(
      NivelIncompativel,
    );
  });
});

describe('AgendaService.desmarcar', () => {
  it('zera marcadoEm sem apagar a linha', async () => {
    const { servico, prisma } = montar();

    await servico.desmarcar(COMUNICADO, ALUNO);

    expect(prisma.itemAgenda.updateMany).toHaveBeenCalledWith({
      where: {
        alunoId: ALUNO.id,
        comunicadoId: COMUNICADO,
        marcadoEm: { not: null },
      },
      data: { marcadoEm: null },
    });
  });

  it('OBRIGATORIO responde DISPENSA_NAO_PERMITIDA e não toca no item', async () => {
    const { servico, prisma } = montar(NivelObrig.OBRIGATORIO);

    await expect(servico.desmarcar(COMUNICADO, ALUNO)).rejects.toThrow(
      DispensaNaoPermitida,
    );
    expect(prisma.itemAgenda.updateMany).not.toHaveBeenCalled();
  });
});

describe('AgendaService.dispensar', () => {
  it('muda o status para DISPENSADO, com a justificativa aparada', async () => {
    const { servico, prisma } = montar(NivelObrig.OBRIGATORIO);
    prisma.itemAgenda.findUnique.mockResolvedValue({
      status: StatusItemAgenda.CONFIRMADO,
      dispensadoEm: null,
    });

    await servico.dispensar(
      COMUNICADO,
      { justificativa: '  Consulta médica  ' },
      ALUNO,
    );

    const dispensa = {
      status: StatusItemAgenda.DISPENSADO,
      justificativa: 'Consulta médica',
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

  it('avisa o autor do comunicado e grava o log, sem a justificativa', async () => {
    const { servico, prisma, notificacoes, auditoria } = montar(
      NivelObrig.OBRIGATORIO,
    );
    prisma.itemAgenda.upsert.mockResolvedValue(item({ id: 'uuid-item' }));

    await servico.dispensar(
      COMUNICADO,
      { justificativa: 'Consulta médica' },
      ALUNO,
    );

    expect(notificacoes.notificar).toHaveBeenCalledWith(
      ['uuid-autor'],
      {
        tipo: 'DISPENSA_REGISTRADA',
        titulo: 'Dispensa registrada',
        mensagem: 'Aluno justificou a ausência em "Simulado".',
        linkRelativo: `/comunicados/${COMUNICADO}/participantes`,
        entidade: 'Comunicado',
        entidadeId: COMUNICADO,
      },
      prisma,
    );
    expect(auditoria.registrar).toHaveBeenCalledWith(
      {
        acao: 'DISPENSA_REGISTRADA',
        entidade: 'ItemAgenda',
        entidadeId: 'uuid-item',
        atorId: ALUNO.id,
        antes: { status: null },
        depois: {
          status: StatusItemAgenda.DISPENSADO,
          comunicadoId: COMUNICADO,
        },
      },
      prisma,
    );
    expect(JSON.stringify(auditoria.registrar.mock.calls)).not.toContain(
      'Consulta médica',
    );
  });

  it('trocar a justificativa avisa o autor de novo', async () => {
    const { servico, prisma, notificacoes } = montar(NivelObrig.OBRIGATORIO);
    prisma.itemAgenda.findUnique.mockResolvedValue({
      status: StatusItemAgenda.DISPENSADO,
      dispensadoEm: ANTES,
    });

    await servico.dispensar(
      COMUNICADO,
      { justificativa: 'Viagem com a família' },
      ALUNO,
    );

    expect(notificacoes.notificar).toHaveBeenCalledTimes(1);
  });

  it('justificativa recusada não avisa nem registra', async () => {
    const { servico, notificacoes, auditoria } = montar(NivelObrig.OBRIGATORIO);

    await expect(
      servico.dispensar(COMUNICADO, { justificativa: 'curta' }, ALUNO),
    ).rejects.toThrow(JustificativaObrigatoria);
    expect(notificacoes.notificar).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('dispensar de novo troca a justificativa e mantém a data original', async () => {
    const { servico, prisma } = montar(NivelObrig.OBRIGATORIO);
    prisma.itemAgenda.findUnique.mockResolvedValue({
      status: StatusItemAgenda.DISPENSADO,
      dispensadoEm: ANTES,
    });

    await servico.dispensar(
      COMUNICADO,
      { justificativa: 'Viagem com a família' },
      ALUNO,
    );

    expect(prisma.itemAgenda.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: {
          status: StatusItemAgenda.DISPENSADO,
          justificativa: 'Viagem com a família',
          dispensadoEm: ANTES,
        },
      }),
    );
  });

  it.each([
    ['ausente', undefined],
    ['vazia', ''],
    ['com 9 caracteres', '123456789'],
    ['só espaços', '            '],
    ['curta depois de aparada', '   curta     '],
  ])('justificativa %s é JUSTIFICATIVA_OBRIGATORIA', async (_caso, justificativa) => {
    const { servico, prisma } = montar(NivelObrig.OBRIGATORIO);

    await expect(
      servico.dispensar(COMUNICADO, { justificativa }, ALUNO),
    ).rejects.toThrow(JustificativaObrigatoria);
    expect(prisma.itemAgenda.upsert).not.toHaveBeenCalled();
  });

  it('aceita justificativa com exatamente 10 caracteres', async () => {
    const { servico } = montar(NivelObrig.OBRIGATORIO);

    await expect(
      servico.dispensar(COMUNICADO, { justificativa: '1234567890' }, ALUNO),
    ).resolves.toBeDefined();
  });

  it.each([NivelObrig.INFORMATIVO, NivelObrig.OPCIONAL])(
    'recusa %s com NIVEL_INCOMPATIVEL',
    async (nivel) => {
      const { servico } = montar(nivel);

      await expect(
        servico.dispensar(COMUNICADO, { justificativa: 'Consulta médica' }, ALUNO),
      ).rejects.toThrow(NivelIncompativel);
    },
  );
});

describe('AgendaService.cancelarDispensa', () => {
  it('volta a CONFIRMADO, limpa justificativa e data, e grava o log', async () => {
    const { servico, prisma, auditoria } = montar(NivelObrig.OBRIGATORIO);
    prisma.itemAgenda.findFirst.mockResolvedValue({ id: 'uuid-item' });

    await servico.cancelarDispensa(COMUNICADO, ALUNO);

    expect(prisma.itemAgenda.findFirst).toHaveBeenCalledWith({
      where: {
        alunoId: ALUNO.id,
        comunicadoId: COMUNICADO,
        status: StatusItemAgenda.DISPENSADO,
      },
      select: { id: true },
    });
    expect(prisma.itemAgenda.update).toHaveBeenCalledWith({
      where: { id: 'uuid-item' },
      data: {
        status: StatusItemAgenda.CONFIRMADO,
        justificativa: null,
        dispensadoEm: null,
      },
    });
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        acao: 'DISPENSA_CANCELADA',
        entidadeId: 'uuid-item',
        atorId: ALUNO.id,
      }),
      prisma,
    );
  });

  it('sem dispensa, não escreve nem registra nada', async () => {
    const { servico, prisma, auditoria } = montar(NivelObrig.OBRIGATORIO);

    await servico.cancelarDispensa(COMUNICADO, ALUNO);

    expect(prisma.itemAgenda.update).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });
});

describe('AgendaService.registrarLeitura', () => {
  it('cria a linha de leitura fora da agenda: sem automático, sem marcação', async () => {
    const { servico, prisma } = montar(NivelObrig.INFORMATIVO, null);
    prisma.itemAgenda.upsert.mockResolvedValue(item({ lidoEm: AGORA }));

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
        update: {},
      }),
    );
    expect(prisma.itemAgenda.update).not.toHaveBeenCalled();
  });

  it('item que já existia sem leitura ganha lidoEm', async () => {
    const { servico, prisma } = montar(NivelObrig.OBRIGATORIO);
    prisma.itemAgenda.upsert.mockResolvedValue(item({ automatico: true }));

    await servico.registrarLeitura(COMUNICADO, ALUNO);

    expect(prisma.itemAgenda.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: CHAVE, data: { lidoEm: AGORA } }),
    );
  });

  it('ler de novo não move a data da primeira leitura', async () => {
    const { servico, prisma } = montar();
    prisma.itemAgenda.upsert.mockResolvedValue(item({ lidoEm: ANTES }));

    const lido = await servico.registrarLeitura(COMUNICADO, ALUNO);

    expect(lido.lidoEm).toEqual(ANTES);
    expect(prisma.itemAgenda.update).not.toHaveBeenCalled();
  });
});
