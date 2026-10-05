import { StatusSolicitacao } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

import { PaginacaoDto } from '../../comum/paginacao/paginacao.dto';
import type { Ordem } from '../../comum/paginacao/paginacao.dto';

const aparar = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const TAMANHO_MAXIMO_DO_PARECER = 1000;

/** Filtros de `GET /autorizacoes` (§5.6). */
export class ListarAutorizacoesDto extends PaginacaoDto {
  @IsOptional()
  @IsEnum(StatusSolicitacao)
  status?: StatusSolicitacao;

  @IsOptional()
  @IsUUID()
  solicitanteId?: string;

  /** Recorte por `solicitadoEm`. */
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'de deve ser uma data ISO 8601.' })
  de?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'ate deve ser uma data ISO 8601.' })
  ate?: Date;

  /** A fila é por ordem de chegada: a §5.6 pede `solicitadoEm asc`. */
  @IsOptional()
  @IsIn(['asc', 'desc'])
  override ordem: Ordem = 'asc';
}

/** Corpo de `POST /autorizacoes/:id/aprovar` (§5.6). */
export class AprovarAutorizacaoDto {
  @IsOptional()
  @Transform(aparar)
  @IsString()
  @MaxLength(TAMANHO_MAXIMO_DO_PARECER)
  observacao?: string;
}

/** Corpo de `POST /autorizacoes/:id/recusar` (§5.6). */
export class RecusarAutorizacaoDto {
  /** Obrigatório: é o que diz ao grêmio o que corrigir antes de reenviar. */
  @Transform(aparar)
  @IsString()
  @IsNotEmpty({ message: 'O parecer é obrigatório.' })
  @MaxLength(TAMANHO_MAXIMO_DO_PARECER)
  parecer!: string;
}
