import { Module } from '@nestjs/common';

import { AgendaController } from './agenda.controller';
import { AgendaService } from './agenda.service';
import { ComunicadoAgendaController } from './comunicado-agenda.controller';
import { FanOutService } from './fan-out.service';
import { SegmentacaoModule } from '../comunicados/segmentacao.module';

/**
 * Itens de agenda, dispensas, fan-out e export ICS.
 *
 * O fan-out (§2.4) materializa a agenda na publicação; as rotas do aluno
 * (§5.8) leem e mexem no que já está materializado.
 */
@Module({
  // Além da segmentação, traz a ComunicadoPolicyService.
  imports: [SegmentacaoModule],
  controllers: [AgendaController, ComunicadoAgendaController],
  providers: [FanOutService, AgendaService],
  // Consumido pela publicação (§6.2) e pelo cadastro de aluno novo (§2.4).
  exports: [FanOutService],
})
export class AgendaModule {}
