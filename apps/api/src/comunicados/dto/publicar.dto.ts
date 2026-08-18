import { IsArray, IsOptional, IsUUID } from 'class-validator';

/** Corpo de `POST /comunicados/:id/publicar` (§5.4). */
export class PublicarComunicadoDto {
  /**
   * Ids dos comunicados cujo conflito o autor já viu e aceita (§6.2).
   *
   * O campo existe desde já porque é contrato da rota na §5.4 e o
   * `ValidationPipe` roda com `forbidNonWhitelisted` — sem ele, o front que
   * seguir a especificação levaria 400. A detecção de conflito em si é da
   * tarefa 7; até lá nada é confirmado porque nada é detectado.
   */
  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  confirmarConflitos: string[] = [];
}
