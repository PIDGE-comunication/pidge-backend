import { Module } from '@nestjs/common';

import { AgendaDoComunicadoController } from './agenda-do-comunicado.controller';
import { AgendaController } from './agenda.controller';
import { AgendaService } from './agenda.service';
import { FanOutService } from './fan-out.service';
import { SegmentacaoModule } from '../comunicados/segmentacao.module';

/** Itens de agenda, dispensas, fan-out (§2.4) e export ICS (§5.8). */
@Module({
  // Traz a segmentação, para o fan-out, e a política de leitura do comunicado,
  // para as rotas do aluno.
  imports: [SegmentacaoModule],
  controllers: [AgendaController, AgendaDoComunicadoController],
  providers: [FanOutService, AgendaService],
  // Consumido pela publicação (§6.2) e pelo cadastro de aluno novo (§2.4).
  exports: [FanOutService],
})
export class AgendaModule {}
