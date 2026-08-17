import { Module } from '@nestjs/common';

import { ComunicadoPolicyService } from './comunicado-policy.service';
import { ComunicadoStateService } from './comunicado-state.service';
import { ComunicadosController } from './comunicados.controller';
import { ComunicadosService } from './comunicados.service';
import { SegmentacaoService } from './segmentacao.service';
import { SegmentosController } from './segmentos.controller';
import { AnosLetivosModule } from '../anos-letivos/anos-letivos.module';

/** CRUD, publicação, máquina de estados e segmentação. */
@Module({
  // A segmentação resolve público-alvo sempre dentro de um ano letivo.
  imports: [AnosLetivosModule],
  controllers: [ComunicadosController, SegmentosController],
  providers: [
    ComunicadosService,
    SegmentacaoService,
    ComunicadoStateService,
    ComunicadoPolicyService,
  ],
  // SegmentacaoService é exportado para o fan-out (tarefa 5) e a detecção de
  // conflito (tarefa 7).
  exports: [SegmentacaoService, ComunicadoStateService],
})
export class ComunicadosModule {}
