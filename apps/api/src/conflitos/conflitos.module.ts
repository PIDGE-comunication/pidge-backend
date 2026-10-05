import { Module } from '@nestjs/common';

import { ConflitoService } from './conflito.service';
import { ConflitosDoComunicadoController } from './conflitos-do-comunicado.controller';
import { ConflitosController } from './conflitos.controller';
import { AnosLetivosModule } from '../anos-letivos/anos-letivos.module';
import { SegmentacaoModule } from '../comunicados/segmentacao.module';

/** Detecção, reavaliação e resolução de conflitos de agenda (§5.7, §6.2, §6.3). */
@Module({
  // A segmentação decide se dois públicos se cruzam (§2.2); o ano letivo é o
  // do dry-run de um comunicado que ainda não existe.
  imports: [SegmentacaoModule, AnosLetivosModule],
  controllers: [ConflitosController, ConflitosDoComunicadoController],
  providers: [ConflitoService],
  // Consumido pela publicação e pela edição de comunicado (§6.2 e §6.3).
  exports: [ConflitoService],
})
export class ConflitosModule {}
