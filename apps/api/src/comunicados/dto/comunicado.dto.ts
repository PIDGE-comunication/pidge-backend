import { NivelObrig } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';

import { SegmentoDto } from './segmento.dto';

/** Markdown. Decidido em 01/12/2026: texto maior vai como PDF anexo. */
export const TAMANHO_MAXIMO_DO_CORPO = 10_000;

const aparar = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Corpo de `POST /comunicados` (§5.4.1). */
export class CriarComunicadoDto {
  @Transform(aparar)
  @IsString()
  @IsNotEmpty({ message: 'O título é obrigatório.' })
  @MaxLength(200)
  titulo!: string;

  @IsString()
  @IsNotEmpty({ message: 'O corpo é obrigatório.' })
  @MaxLength(TAMANHO_MAXIMO_DO_CORPO)
  corpo!: string;

  @IsEnum(NivelObrig, { message: 'Nível de obrigatoriedade inválido.' })
  nivel!: NivelObrig;

  @Type(() => Date)
  @IsDate({ message: 'inicioExibicao deve ser uma data ISO 8601.' })
  inicioExibicao!: Date;

  @Type(() => Date)
  @IsDate({ message: 'fimExibicao deve ser uma data ISO 8601.' })
  fimExibicao!: Date;

  /** `null` quando o comunicado não tem evento (§2.1). */
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'inicioEvento deve ser uma data ISO 8601 ou null.' })
  inicioEvento: Date | null = null;

  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'fimEvento deve ser uma data ISO 8601 ou null.' })
  fimEvento: Date | null = null;

  @IsOptional()
  @Transform(aparar)
  @IsString()
  @MaxLength(200)
  local: string | null = null;

  @IsArray()
  @ArrayMinSize(1, { message: 'Informe pelo menos um segmento.' })
  @ValidateNested({ each: true })
  @Type(() => SegmentoDto)
  segmentos!: SegmentoDto[];

  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  anexosIds: string[] = [];
}

/**
 * Corpo de `PATCH /comunicados/:id`.
 *
 * Tudo opcional, mas `segmentos` é substituição completa quando informado —
 * não há merge parcial de segmentação.
 */
export class AtualizarComunicadoDto {
  @IsOptional()
  @Transform(aparar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  titulo?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(TAMANHO_MAXIMO_DO_CORPO)
  corpo?: string;

  @IsOptional()
  @IsEnum(NivelObrig)
  nivel?: NivelObrig;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  inicioExibicao?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  fimExibicao?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  inicioEvento?: Date | null;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  fimEvento?: Date | null;

  @IsOptional()
  @Transform(aparar)
  @IsString()
  @MaxLength(200)
  local?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SegmentoDto)
  segmentos?: SegmentoDto[];

  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  anexosIds?: string[];

  /**
   * Só tem efeito ao editar um comunicado `PUBLICADO`: ids dos comunicados cujo
   * conflito novo o autor já viu e aceita (§6.3), como em `POST /publicar`.
   */
  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  confirmarConflitos?: string[];
}
