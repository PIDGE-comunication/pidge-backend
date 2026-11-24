import { Module } from '@nestjs/common';

import { ManutencaoService } from './manutencao.service';
import { ConflitosModule } from '../conflitos/conflitos.module';
import { UploadsModule } from '../uploads/uploads.module';

/**
 * A rotina de hora em hora: arquivamento por fim da exibição, limpeza do que
 * expirou e política de retenção (decidida em 24/11/2026).
 *
 * Traz os conflitos, para resolver os do comunicado arquivado, e o
 * armazenamento dos anexos, para apagar o arquivo do órfão. Prisma, auditoria,
 * relógio e configuração são globais.
 */
@Module({
  imports: [ConflitosModule, UploadsModule],
  providers: [ManutencaoService],
  exports: [ManutencaoService],
})
export class ManutencaoModule {}
