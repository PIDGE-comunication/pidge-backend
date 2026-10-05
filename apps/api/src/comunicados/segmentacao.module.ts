import { Module } from '@nestjs/common';

import { ComunicadoPolicyService } from './comunicado-policy.service';
import { SegmentacaoService } from './segmentacao.service';
import { AnosLetivosModule } from '../anos-letivos/anos-letivos.module';

/**
 * A segmentação e a política de acesso, separadas do resto do módulo de
 * comunicados.
 *
 * Existe para quebrar o ciclo: `comunicados` precisa do fan-out de agenda para
 * publicar (§6.2), e `agenda` precisa da segmentação para saber quem é o
 * público-alvo (§2.4) e da política para saber se o aluno pode abrir o
 * comunicado que quer marcar ou dispensar (§5.8). Com as duas em um módulo
 * próprio, os dois lados as importam sem depender um do outro.
 */
@Module({
  // A segmentação resolve público-alvo sempre dentro de um ano letivo.
  imports: [AnosLetivosModule],
  providers: [SegmentacaoService, ComunicadoPolicyService],
  exports: [SegmentacaoService, ComunicadoPolicyService],
})
export class SegmentacaoModule {}
