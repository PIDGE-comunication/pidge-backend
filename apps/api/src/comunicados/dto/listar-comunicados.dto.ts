import { NivelObrig, Serie, StatusComunicado, Turno } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';

import { PaginacaoDto } from '../../comum/paginacao/paginacao.dto';

export const CAMPOS_ORDENAVEIS = [
  'criadoEm',
  'atualizadoEm',
  'inicioExibicao',
  'inicioEvento',
  'titulo',
] as const;

export type CampoOrdenavel = (typeof CAMPOS_ORDENAVEIS)[number];

/** Filtros de `GET /comunicados` (§5.4). */
export class ListarComunicadosDto extends PaginacaoDto {
  @IsOptional()
  @IsEnum(StatusComunicado)
  status?: StatusComunicado;

  @IsOptional()
  @IsEnum(NivelObrig)
  nivel?: NivelObrig;

  @IsOptional()
  @IsUUID()
  autorId?: string;

  @IsOptional()
  @IsUUID()
  cursoId?: string;

  @IsOptional()
  @IsEnum(Serie)
  serie?: Serie;

  @IsOptional()
  @IsEnum(Turno)
  turno?: Turno;

  /**
   * Recorte de período. Casa com comunicados cuja **janela de exibição** cruza
   * `[de, ate]` — e não a janela do evento, porque comunicado informativo não
   * tem evento e desapareceria do filtro sem aviso.
   */
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'de deve ser uma data ISO 8601.' })
  de?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'ate deve ser uma data ISO 8601.' })
  ate?: Date;

  /** Casa com título ou corpo. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  busca?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  anoLetivo?: number;

  @IsOptional()
  @IsIn(CAMPOS_ORDENAVEIS)
  ordenarPor: CampoOrdenavel = 'criadoEm';
}
