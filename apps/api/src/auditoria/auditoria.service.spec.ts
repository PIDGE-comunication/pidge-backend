import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';

import { ACOES_DE_AUDITORIA, ENTIDADES_AUDITADAS } from './acoes';
import { AuditoriaService, EventoDeAuditoria } from './auditoria.service';
import {
  ContextoDaRequisicaoMiddleware,
  ipDaRequisicao,
} from './contexto-da-requisicao';
import { ListarAuditoriaDto } from './dto/listar-auditoria.dto';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';

const AGORA = new Date('2026-09-01T12:00:00.000Z');

const EVENTO: EventoDeAuditoria = {
  acao: 'COMUNICADO_PUBLICADO',
  entidade: 'Comunicado',
  entidadeId: 'uuid-comunicado',
  atorId: 'uuid-ator',
  antes: { status: 'RASCUNHO' },
  depois: { status: 'PUBLICADO' },
};

function clienteFalso() {
  return {
    logAuditoria: {
      create: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    $transaction: jest
      .fn()
      .mockImplementation((consultas: Promise<unknown>[]) => Promise.all(consultas)),
  };
}

function montar() {
  const prisma = clienteFalso();
  const servico = new AuditoriaService(
    prisma as unknown as PrismaService,
    { agora: () => AGORA } as RelogioService,
  );

  return { servico, prisma };
}

/** Roda `acao` como se estivesse dentro de uma requisição vinda de `ip`. */
function emRequisicao<T>(ip: string | undefined, acao: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    new ContextoDaRequisicaoMiddleware().use(
      { ip } as Request,
      {} as Response,
      () => {
        acao().then(resolve, reject);
      },
    );
  });
}

describe('AuditoriaService.registrar', () => {
  it('grava o evento com a data do relógio', async () => {
    const { servico, prisma } = montar();

    await servico.registrar(EVENTO);

    expect(prisma.logAuditoria.create).toHaveBeenCalledWith({
      data: {
        atorId: 'uuid-ator',
        acao: 'COMUNICADO_PUBLICADO',
        entidade: 'Comunicado',
        entidadeId: 'uuid-comunicado',
        payloadAntes: { status: 'RASCUNHO' },
        payloadDepois: { status: 'PUBLICADO' },
        ip: null,
        criadoEm: AGORA,
      },
    });
  });

  it('pega o IP da requisição em andamento, sem recebê-lo por parâmetro', async () => {
    const { servico, prisma } = montar();

    await emRequisicao('203.0.113.7', () => servico.registrar(EVENTO));

    expect(prisma.logAuditoria.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ ip: '203.0.113.7' }) as unknown,
    });
  });

  it('escreve na transação de quem chamou', async () => {
    const { servico, prisma } = montar();
    const tx = clienteFalso();

    await servico.registrar(EVENTO, tx as unknown as Prisma.TransactionClient);

    expect(tx.logAuditoria.create).toHaveBeenCalled();
    expect(prisma.logAuditoria.create).not.toHaveBeenCalled();
  });

  it('propaga a falha, para a transação de quem chamou ser desfeita', async () => {
    const { servico, prisma } = montar();
    prisma.logAuditoria.create.mockRejectedValue(new Error('banco fora do ar'));

    await expect(servico.registrar(EVENTO)).rejects.toThrow('banco fora do ar');
  });
});

describe('contexto da requisição', () => {
  it('fora de uma requisição, não há IP', () => {
    expect(ipDaRequisicao()).toBeNull();
  });

  it('cada requisição enxerga só o próprio IP, mesmo em paralelo', async () => {
    const esperar = (ms: number) =>
      new Promise((resolve) => setTimeout(resolve, ms));

    const [lenta, rapida] = await Promise.all([
      emRequisicao('198.51.100.1', async () => {
        await esperar(20);
        return ipDaRequisicao();
      }),
      emRequisicao('198.51.100.2', async () => {
        await esperar(1);
        return ipDaRequisicao();
      }),
    ]);

    expect(lenta).toBe('198.51.100.1');
    expect(rapida).toBe('198.51.100.2');
  });

  it('requisição sem IP conhecido vira null', async () => {
    expect(await emRequisicao(undefined, async () => ipDaRequisicao())).toBeNull();
  });
});

describe('AuditoriaService.listar', () => {
  it('sem filtro, lista tudo do mais recente para o mais antigo', async () => {
    const { servico, prisma } = montar();

    await servico.listar(new ListarAuditoriaDto());

    expect(prisma.logAuditoria.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {},
        orderBy: [{ criadoEm: 'desc' }, { id: 'asc' }],
      }),
    );
  });

  it('aplica os cinco filtros da §5.11', async () => {
    const { servico, prisma } = montar();
    const de = new Date('2026-09-01T00:00:00.000Z');
    const ate = new Date('2026-09-30T00:00:00.000Z');
    const filtros = Object.assign(new ListarAuditoriaDto(), {
      acao: 'USUARIO_EXCLUIDO',
      entidade: 'Usuario',
      atorId: 'uuid-sa',
      de,
      ate,
    });

    await servico.listar(filtros);

    expect(prisma.logAuditoria.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          acao: 'USUARIO_EXCLUIDO',
          entidade: 'Usuario',
          atorId: 'uuid-sa',
          criadoEm: { gte: de, lte: ate },
        },
      }),
    );
  });
});

describe('catálogo de auditoria', () => {
  it('não repete ação nem entidade', () => {
    expect(new Set(ACOES_DE_AUDITORIA).size).toBe(ACOES_DE_AUDITORIA.length);
    expect(new Set(ENTIDADES_AUDITADAS).size).toBe(ENTIDADES_AUDITADAS.length);
  });

  it('cobre o que a especificação cita pelo nome', () => {
    expect(ACOES_DE_AUDITORIA).toEqual(
      expect.arrayContaining([
        'COMUNICADO_PUBLICADO',
        'DISPENSA_REGISTRADA',
        'USUARIO_EXCLUIDO',
      ]),
    );
  });
});
