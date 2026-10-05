import { IsArray, IsOptional, IsUUID } from 'class-validator';

/** Corpo de `POST /comunicados/:id/publicar` (§5.4). */
export class PublicarComunicadoDto {
  /**
   * Ids dos comunicados cujo conflito o autor já viu e aceita (§6.2).
   *
   * Precisa cobrir todos os conflitos que a publicação encontrar; se faltar
   * um, a resposta é `409 CONFLITO_DE_AGENDA` com os que ficaram de fora.
   */
  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  confirmarConflitos: string[] = [];
}
