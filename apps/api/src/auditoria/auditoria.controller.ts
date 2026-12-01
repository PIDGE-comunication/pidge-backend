import { Controller, Get, Query } from '@nestjs/common';
import { Papel } from '@prisma/client';

import { AuditoriaService } from './auditoria.service';
import { ListarAuditoriaDto } from './dto/listar-auditoria.dto';
import { LogDeAuditoria } from './tipos';
import { Papeis } from '../auth/decorators';
import type { RespostaPaginada } from '../comum/paginacao/resposta-paginada';
import { RespondePaginado } from '../comum/openapi/respostas';

/** Consulta do log de auditoria, só para o Super Admin (§5.11 e §7). */
@Papeis(Papel.SUPER_ADMIN)
@Controller('auditoria')
export class AuditoriaController {
  constructor(private readonly auditoria: AuditoriaService) {}

  @RespondePaginado(LogDeAuditoria)
  @Get()
  async listar(
    @Query() filtros: ListarAuditoriaDto,
  ): Promise<RespostaPaginada<LogDeAuditoria>> {
    return this.auditoria.listar(filtros);
  }
}
