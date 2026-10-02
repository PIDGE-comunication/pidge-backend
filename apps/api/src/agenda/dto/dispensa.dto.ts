import { IsOptional, IsString } from 'class-validator';

export const TAMANHO_MINIMO_DA_JUSTIFICATIVA = 10;

/** Corpo de `POST /comunicados/:id/dispensa` (§5.8). */
export class DispensaDto {
  /**
   * Opcional aqui de propósito: texto ausente ou curto é
   * `422 JUSTIFICATIVA_OBRIGATORIA` (tabela 4.1), e não o 400 genérico do
   * `ValidationPipe`. Quem cobra o mínimo é o `AgendaService`.
   */
  @IsOptional()
  @IsString()
  justificativa?: string;
}
