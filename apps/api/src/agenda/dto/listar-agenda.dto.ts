import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDate, IsIn, IsOptional } from 'class-validator';

export const VISOES_DA_AGENDA = ['mes', 'semana', 'lista'] as const;

export type VisaoDaAgenda = (typeof VISOES_DA_AGENDA)[number];

/** Filtros de `GET /agenda` (§5.8). */
export class ListarAgendaDto {
  /**
   * Recorte de período. Casa com itens cuja **janela do evento** cruza
   * `[de, ate]`. Sem os dois, vem a agenda inteira.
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
   * Como o front vai desenhar. É contrato da rota e por isso é validado, mas
   * não muda a resposta: o recorte é sempre `de`/`ate` e montar mês, semana ou
   * lista é trabalho do cliente. Decidido em 05/10/2026.
   */
  @IsOptional()
  @IsIn(VISOES_DA_AGENDA)
  visao?: VisaoDaAgenda;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value;
  })
  @IsBoolean()
  incluirDispensados: boolean = false;
}
