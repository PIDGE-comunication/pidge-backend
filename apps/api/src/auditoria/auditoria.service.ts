import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import type { AcaoDeAuditoria, EntidadeAuditada } from './acoes';
import { ipDaRequisicao } from './contexto-da-requisicao';
import { ListarAuditoriaDto } from './dto/listar-auditoria.dto';
import type { LogDeAuditoria } from './tipos';
import { paginar, RespostaPaginada } from '../comum/paginacao/resposta-paginada';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';

export interface EventoDeAuditoria {
  acao: AcaoDeAuditoria;
  entidade: EntidadeAuditada;
  entidadeId: string;
  /** Quem fez. `null` só para o que o sistema faz sozinho. */
  atorId: string | null;
  /** O estado relevante antes e depois. Nunca senha, hash ou token. */
  antes?: Prisma.InputJsonObject;
  depois?: Prisma.InputJsonObject;
}

/**
 * Log de auditoria (§5.11).
 *
 * `registrar` recebe o `tx` de quem chama e grava **na mesma transação** da
 * escrita auditada: se a escrita falhar, o log não fica; se o log falhar, a
 * escrita não acontece. É por isso que ele é chamado explicitamente em cada
 * service, e não por um interceptor genérico depois da resposta.
 *
 * O IP vem do contexto da requisição, sem passar por parâmetro.
 */
@Injectable()
export class AuditoriaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly relogio: RelogioService,
  ) {}

  async registrar(
    evento: EventoDeAuditoria,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    await tx.logAuditoria.create({
      data: {
        atorId: evento.atorId,
        acao: evento.acao,
        entidade: evento.entidade,
        entidadeId: evento.entidadeId,
        payloadAntes: evento.antes,
        payloadDepois: evento.depois,
        ip: ipDaRequisicao(),
        criadoEm: this.relogio.agora(),
      },
    });
  }

  /** `GET /auditoria` — do mais recente para o mais antigo. */
  async listar(
    filtros: ListarAuditoriaDto,
  ): Promise<RespostaPaginada<LogDeAuditoria>> {
    const where: Prisma.LogAuditoriaWhereInput = {
      ...(filtros.acao === undefined ? {} : { acao: filtros.acao }),
      ...(filtros.entidade === undefined ? {} : { entidade: filtros.entidade }),
      ...(filtros.atorId === undefined ? {} : { atorId: filtros.atorId }),
      ...(filtros.de === undefined && filtros.ate === undefined
        ? {}
        : { criadoEm: { gte: filtros.de, lte: filtros.ate } }),
    };

    const [dados, total] = await this.prisma.$transaction([
      this.prisma.logAuditoria.findMany({
        where,
        select: {
          id: true,
          acao: true,
          entidade: true,
          entidadeId: true,
          payloadAntes: true,
          payloadDepois: true,
          ip: true,
          criadoEm: true,
          ator: { select: { id: true, nome: true, papel: true } },
        },
        orderBy: [{ criadoEm: filtros.ordem }, { id: 'asc' }],
        skip: filtros.pular,
        take: filtros.limite,
      }),
      this.prisma.logAuditoria.count({ where }),
    ]);

    return paginar(dados, total, filtros.page, filtros.limite);
  }
}
