import { Serie, Turno } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';

/**
 * Tripla da §2.2. Campo ausente ou `null` significa "todos".
 *
 * `@IsOptional()` do class-validator já aceita `null`, que é justamente o valor
 * com significado aqui — não é o mesmo que "não informado".
 */
export class SegmentoDto {
  @IsOptional()
  @IsUUID(undefined, { message: 'cursoId deve ser um uuid ou null.' })
  cursoId: string | null = null;

  @IsOptional()
  @IsEnum(Serie, { message: 'serie inválida.' })
  serie: Serie | null = null;

  @IsOptional()
  @IsEnum(Turno, { message: 'turno inválido.' })
  turno: Turno | null = null;
}

/** Corpo de `POST /segmentos/previa`. */
export class PreviaDeSegmentacaoDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Informe pelo menos um segmento.' })
  @ValidateNested({ each: true })
  @Type(() => SegmentoDto)
  segmentos!: SegmentoDto[];
}
