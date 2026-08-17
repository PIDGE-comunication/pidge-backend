import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

/** Teto da seção 4 da especificação. */
export const LIMITE_MAXIMO = 100;
export const LIMITE_PADRAO = 20;

export type Ordem = 'asc' | 'desc';

/** `?page=1&limite=20&ordenarPor=criadoEm&ordem=desc` (seção 4). */
export class PaginacaoDto {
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

  @IsOptional()
  @IsIn(['asc', 'desc'])
  ordem: Ordem = 'desc';

  /** Quantos registros pular, derivado de page e limite. */
  get pular(): number {
    return (this.page - 1) * this.limite;
  }
}
