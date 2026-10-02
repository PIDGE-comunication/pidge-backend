import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDate, IsIn, IsOptional } from 'class-validator';

import { PaginacaoDto } from '../../comum/paginacao/paginacao.dto';
import type { Ordem } from '../../comum/paginacao/paginacao.dto';

export const VISOES_DA_AGENDA = ['mes', 'semana', 'lista'] as const;

export type VisaoDaAgenda = (typeof VISOES_DA_AGENDA)[number];

/** `GET /agenda?de=&ate=&visao=mes|semana|lista&incluirDispensados=true` (§5.8). */
export class ListarAgendaDto extends PaginacaoDto {
  /**
   * Recorte de período, por sobreposição com a **janela do evento** (§2.1): é
   * ela que ocupa a agenda, não a de exibição.
   */
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'de deve ser uma data ISO 8601.' })
  de?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'ate deve ser uma data ISO 8601.' })
  ate?: Date;

  /**
   * Dica de apresentação do front. É validada, mas não muda a consulta: quem
   * recorta o período é `de`/`ate`. Decidido em 01/10/2026.
   */
  @IsOptional()
  @IsIn(VISOES_DA_AGENDA)
  visao?: VisaoDaAgenda;

  /** Por padrão a agenda só traz `CONFIRMADO`. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  incluirDispensados: boolean = false;

  /** Agenda se lê do evento mais próximo para o mais distante. */
  @IsOptional()
  @IsIn(['asc', 'desc'])
  override ordem: Ordem = 'asc';
}
