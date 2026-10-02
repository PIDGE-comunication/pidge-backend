import { Module } from '@nestjs/common';

import { ComunicadoPolicyService } from './comunicado-policy.service';
import { SegmentacaoService } from './segmentacao.service';
import { AnosLetivosModule } from '../anos-letivos/anos-letivos.module';

/**
 * A segmentação e a política de acesso, separadas do resto do módulo de
 * comunicados.
 *
 * Existe para quebrar o ciclo: `comunicados` precisa do fan-out de agenda para
 * publicar (§6.2) e `agenda` precisa da segmentação para saber quem é o
 * público-alvo (§2.4). Com a segmentação em um módulo próprio, os dois a
 * importam sem depender um do outro.
 *
 * A `ComunicadoPolicyService` veio para cá na tarefa 6 pelo mesmo motivo: as
 * rotas de agenda do aluno (§5.8) exigem a checagem de "pode abrir este
 * comunicado", e ela só depende do que este módulo já tem.
 */
@Module({
  // A segmentação resolve público-alvo sempre dentro de um ano letivo.
  imports: [AnosLetivosModule],
  providers: [SegmentacaoService, ComunicadoPolicyService],
  exports: [SegmentacaoService, ComunicadoPolicyService],
})
export class SegmentacaoModule {}
