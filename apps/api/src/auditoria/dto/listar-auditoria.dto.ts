import { Type } from 'class-transformer';
import { IsDate, IsIn, IsOptional, IsUUID } from 'class-validator';

import { PaginacaoDto } from '../../comum/paginacao/paginacao.dto';
import { ACOES_DE_AUDITORIA, ENTIDADES_AUDITADAS } from '../acoes';
import type { AcaoDeAuditoria, EntidadeAuditada } from '../acoes';

/** Filtros de `GET /auditoria` (§5.11). */
export class ListarAuditoriaDto extends PaginacaoDto {
  @IsOptional()
  @IsIn(ACOES_DE_AUDITORIA)
  acao?: AcaoDeAuditoria;

  @IsOptional()
  @IsIn(ENTIDADES_AUDITADAS)
  entidade?: EntidadeAuditada;

  @IsOptional()
  @IsUUID()
  atorId?: string;

  /** Recorte por `criadoEm`. */
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'de deve ser uma data ISO 8601.' })
  de?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'ate deve ser uma data ISO 8601.' })
  ate?: Date;
}
