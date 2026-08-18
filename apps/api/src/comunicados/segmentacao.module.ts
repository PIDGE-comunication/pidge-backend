import { Module } from '@nestjs/common';

import { SegmentacaoService } from './segmentacao.service';
import { AnosLetivosModule } from '../anos-letivos/anos-letivos.module';

/**
 * Só a segmentação, separada do resto do módulo de comunicados.
 *
 * Existe para quebrar o ciclo: `comunicados` precisa do fan-out de agenda para
 * publicar (§6.2) e `agenda` precisa da segmentação para saber quem é o
 * público-alvo (§2.4). Com a segmentação em um módulo próprio, os dois a
 * importam sem depender um do outro.
 */
@Module({
  // A segmentação resolve público-alvo sempre dentro de um ano letivo.
  imports: [AnosLetivosModule],
  providers: [SegmentacaoService],
  exports: [SegmentacaoService],
})
export class SegmentacaoModule {}
