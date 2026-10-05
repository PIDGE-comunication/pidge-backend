import { StatusConflito } from '@prisma/client';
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

import { SegmentoDto } from '../../comunicados/dto/segmento.dto';
import { PaginacaoDto } from '../../comum/paginacao/paginacao.dto';

/** Filtros de `GET /conflitos` (§5.7). */
export class ListarConflitosDto extends PaginacaoDto {
  @IsOptional()
  @IsEnum(StatusConflito)
  status?: StatusConflito;
}

/** Corpo de `POST /conflitos/:id/autorizar-convivencia` (§5.7). */
export class AutorizarConvivenciaDto {
  /**
   * Obrigatória, sem tamanho mínimo (decidido em 05/10/2026): é o único
   * registro de por que os dois eventos podem coexistir.
   */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'A observação é obrigatória.' })
  @MaxLength(1000)
  observacao!: string;
}

/**
 * Corpo de `POST /comunicados/verificar-conflitos` (§5.4): "igual ao de
 * criação (+ `comunicadoId?` ao editar)".
 *
 * A rota é chamada no `onBlur` dos campos de data e de segmento, com o
 * formulário pela metade. Por isso só a segmentação é exigida; os demais campos
 * do corpo de criação são aceitos — para o front poder mandar o formulário
 * inteiro sem levar 400 do `forbidNonWhitelisted` — e ignorados.
 */
export class VerificarConflitosDto {
  /** Ao editar: o próprio comunicado não conflita consigo mesmo. */
  @IsOptional()
  @IsUUID()
  comunicadoId?: string;

  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'inicioEvento deve ser uma data ISO 8601 ou null.' })
  inicioEvento: Date | null = null;

  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'fimEvento deve ser uma data ISO 8601 ou null.' })
  fimEvento: Date | null = null;

  @IsArray()
  @ArrayMinSize(1, { message: 'Informe pelo menos um segmento.' })
  @ValidateNested({ each: true })
  @Type(() => SegmentoDto)
  segmentos!: SegmentoDto[];

  @IsOptional()
  titulo?: unknown;

  @IsOptional()
  corpo?: unknown;

  @IsOptional()
  nivel?: unknown;

  @IsOptional()
  inicioExibicao?: unknown;

  @IsOptional()
  fimExibicao?: unknown;

  @IsOptional()
  local?: unknown;

  @IsOptional()
  anexosIds?: unknown;
}
