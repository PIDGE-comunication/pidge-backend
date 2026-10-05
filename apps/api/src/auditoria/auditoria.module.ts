import { Global, Module } from '@nestjs/common';

import { AuditoriaController } from './auditoria.controller';
import { AuditoriaService } from './auditoria.service';

/**
 * Registro e consulta do log de auditoria (§5.11).
 *
 * `@Global` porque quase todo módulo de domínio grava log, e nenhum deles é
 * importado por este — então não há ciclo a evitar, só repetição de `imports`.
 */
@Global()
@Module({
  controllers: [AuditoriaController],
  providers: [AuditoriaService],
  exports: [AuditoriaService],
})
export class AuditoriaModule {}
