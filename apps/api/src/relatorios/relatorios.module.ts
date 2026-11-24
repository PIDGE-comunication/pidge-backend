import { Module } from '@nestjs/common';

import { RelatoriosController } from './relatorios.controller';
import { RelatoriosService } from './relatorios.service';
import { SegmentacaoModule } from '../comunicados/segmentacao.module';

/**
 * Relatórios de engajamento (§5.9): participantes, exportação e métricas.
 *
 * Importa só a segmentação, que traz o público-alvo e a política de posse.
 * Auditoria, Prisma e relógio são globais.
 */
@Module({
  imports: [SegmentacaoModule],
  controllers: [RelatoriosController],
  providers: [RelatoriosService],
})
export class RelatoriosModule {}
