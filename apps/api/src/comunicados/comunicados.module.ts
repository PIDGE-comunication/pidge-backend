import { Module } from '@nestjs/common';

import { ComunicadoStateService } from './comunicado-state.service';
import { ComunicadosController } from './comunicados.controller';
import { ComunicadosService } from './comunicados.service';
import { SegmentacaoModule } from './segmentacao.module';
import { SegmentosController } from './segmentos.controller';
import { AgendaModule } from '../agenda/agenda.module';
import { AnosLetivosModule } from '../anos-letivos/anos-letivos.module';
import { ConflitosModule } from '../conflitos/conflitos.module';

/** CRUD, publicação, máquina de estados e segmentação. */
@Module({
  imports: [
    AnosLetivosModule,
    SegmentacaoModule,
    // Publicar dispara o fan-out de agenda (§2.4).
    AgendaModule,
    // Publicar e editar passam pela detecção de conflito (§6.2 e §6.3).
    ConflitosModule,
  ],
  controllers: [ComunicadosController, SegmentosController],
  // `ComunicadoPolicyService` vem do `SegmentacaoModule`.
  providers: [ComunicadosService, ComunicadoStateService],
  // O módulo de autorizações usa a máquina de estados e o preview do
  // comunicado (§5.6).
  exports: [SegmentacaoModule, ComunicadoStateService, ComunicadosService],
})
export class ComunicadosModule {}
