import { Module } from '@nestjs/common';

import { FanOutService } from './fan-out.service';
import { SegmentacaoModule } from '../comunicados/segmentacao.module';

/**
 * Itens de agenda, dispensas, fan-out e export ICS.
 *
 * Por ora só o fan-out (§2.4). As rotas de `/agenda` são da tarefa 6.
 */
@Module({
  imports: [SegmentacaoModule],
  providers: [FanOutService],
  // Consumido pela publicação (§6.2) e pelo cadastro de aluno novo (§2.4).
  exports: [FanOutService],
})
export class AgendaModule {}
