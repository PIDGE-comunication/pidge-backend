import { Papel, Serie, Turno } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsIn, IsOptional, IsString, IsUUID } from 'class-validator';

import { PaginacaoDto } from '../../comum/paginacao/paginacao.dto';

/** Campos aceitos em `?ordenarPor=`. Lista fechada, para não virar SQL aberto. */
export const CAMPOS_ORDENAVEIS = [
  'nome',
  'email',
  'criadoEm',
  'ultimoLoginEm',
] as const;

export type CampoOrdenavel = (typeof CAMPOS_ORDENAVEIS)[number];

/** Filtros de `GET /usuarios` (§5.2). */
export class ListarUsuariosDto extends PaginacaoDto {
  @IsOptional()
  @IsEnum(Papel)
  papel?: Papel;

  @IsOptional()
  @IsUUID()
  cursoId?: string;

  @IsOptional()
  @IsEnum(Serie)
  serie?: Serie;

  @IsOptional()
  @IsEnum(Turno)
  turno?: Turno;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value;
  })
  @IsBoolean()
  ativo?: boolean;

  /** Casa com nome, e-mail ou matrícula. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  busca?: string;

  @IsOptional()
  @IsIn(CAMPOS_ORDENAVEIS)
  ordenarPor: CampoOrdenavel = 'criadoEm';
}
