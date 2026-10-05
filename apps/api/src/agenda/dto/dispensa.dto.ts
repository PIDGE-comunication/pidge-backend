import { IsOptional, IsString } from 'class-validator';

/** Corpo de `POST /comunicados/:id/dispensa` (§5.8 e §6.4). */
export class DispensaDto {
  /**
   * Opcional e sem tamanho mínimo aqui de propósito: a tabela 4.1 pede
   * `422 JUSTIFICATIVA_OBRIGATORIA` para "sem texto ou com menos de 10
   * caracteres", e o `ValidationPipe` responderia 400 genérico. Quem cobra o
   * mínimo é o `AgendaService`.
   */
  @IsOptional()
  @IsString()
  justificativa?: string;
}
