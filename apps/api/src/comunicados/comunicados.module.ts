import { Module } from '@nestjs/common';

import { ComunicadoPolicyService } from './comunicado-policy.service';
import { ComunicadoStateService } from './comunicado-state.service';
import { ComunicadosController } from './comunicados.controller';
import { ComunicadosService } from './comunicados.service';
import { SegmentacaoModule } from './segmentacao.module';
import { SegmentosController } from './segmentos.controller';
import { AgendaModule } from '../agenda/agenda.module';
import { AnosLetivosModule } from '../anos-letivos/anos-letivos.module';

/** CRUD, publicação, máquina de estados e segmentação. */
@Module({
  imports: [
    AnosLetivosModule,
    SegmentacaoModule,
    // Publicar dispara o fan-out de agenda (§2.4).
    AgendaModule,
  ],
  controllers: [ComunicadosController, SegmentosController],
  providers: [
    ComunicadosService,
    ComunicadoStateService,
    ComunicadoPolicyService,
  ],
  // A segmentação é reexportada para a detecção de conflito (tarefa 7).
  exports: [SegmentacaoModule, ComunicadoStateService],
})
export class ComunicadosModule {}
