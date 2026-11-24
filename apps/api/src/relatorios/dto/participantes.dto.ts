import { Serie, Turno } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import {
  LIMITE_MAXIMO,
  LIMITE_PADRAO,
} from '../../comum/paginacao/paginacao.dto';
import type { Ordem } from '../../comum/paginacao/paginacao.dto';
import { STATUS_DE_PARTICIPANTE } from '../tipos';
import type { StatusDeParticipante } from '../tipos';

export const CAMPOS_ORDENAVEIS_DE_PARTICIPANTES = [
  'nome',
  'turma',
  'status',
  'lidoEm',
] as const;

export type CampoOrdenavelDeParticipante =
  (typeof CAMPOS_ORDENAVEIS_DE_PARTICIPANTES)[number];

export const FORMATOS_DE_EXPORTACAO = ['xlsx', 'csv'] as const;

export type FormatoDeExportacao = (typeof FORMATOS_DE_EXPORTACAO)[number];

/**
 * Filtros de `GET /comunicados/:id/participantes` e do `/exportar` (§5.9).
 * A exportação é "a mesma lista", então os dois compartilham a classe.
 */
export class FiltrosDeParticipantesDto {
  @IsOptional()
  @IsIn(STATUS_DE_PARTICIPANTE, {
    message: `status deve ser um de: ${STATUS_DE_PARTICIPANTE.join(', ')}.`,
  })
  status?: StatusDeParticipante;

  /** `true` só quem leu; `false` só quem não leu. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value;
  })
  @IsBoolean({ message: 'lido deve ser true ou false.' })
  lido?: boolean;

  @IsOptional()
  @IsUUID('4', { message: 'cursoId deve ser um uuid.' })
  cursoId?: string;

  @IsOptional()
  @IsEnum(Serie, { message: 'Série inválida.' })
  serie?: Serie;

  @IsOptional()
  @IsEnum(Turno, { message: 'Turno inválido.' })
  turno?: Turno;

  /** Casa com o nome (sem acento nem caixa) ou com a matrícula. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(150)
  busca?: string;

  @IsOptional()
  @IsIn(CAMPOS_ORDENAVEIS_DE_PARTICIPANTES, {
    message: `ordenarPor deve ser um de: ${CAMPOS_ORDENAVEIS_DE_PARTICIPANTES.join(', ')}.`,
  })
  ordenarPor: CampoOrdenavelDeParticipante = 'nome';

  /** Lista nominal: o natural é a ordem alfabética, então o padrão é `asc`. */
  @IsOptional()
  @IsIn(['asc', 'desc'], { message: 'ordem deve ser asc ou desc.' })
  ordem: Ordem = 'asc';
}

/** `GET /comunicados/:id/participantes` — paginado como o resto (§4). */
export class ListarParticipantesDto extends FiltrosDeParticipantesDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(LIMITE_MAXIMO, {
    message: `O limite máximo é ${LIMITE_MAXIMO} registros por página.`,
  })
  limite: number = LIMITE_PADRAO;

  get pular(): number {
    return (this.page - 1) * this.limite;
  }
}

/** `GET /comunicados/:id/participantes/exportar` — a lista inteira, sem página. */
export class ExportarParticipantesDto extends FiltrosDeParticipantesDto {
  @IsOptional()
  @IsIn(FORMATOS_DE_EXPORTACAO, { message: 'formato deve ser xlsx ou csv.' })
  formato: FormatoDeExportacao = 'xlsx';
}
