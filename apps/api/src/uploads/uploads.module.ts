import { Module } from '@nestjs/common';

import { ARMAZENAMENTO_DE_ARQUIVOS } from './armazenamento-de-arquivos';
import { ArmazenamentoEmDisco } from './armazenamento-em-disco.service';
import { UploadsController } from './uploads.controller';
import { UploadsService } from './uploads.service';
import { SegmentacaoModule } from '../comunicados/segmentacao.module';

/**
 * Anexos de comunicado (§5.5).
 *
 * O conteúdo vai para o disco do servidor. Para trocar por outro armazenamento,
 * basta outra classe que implemente `ArmazenamentoDeArquivos` e a troca do
 * `useExisting` abaixo.
 */
@Module({
  // Traz a política de leitura do comunicado, que decide se o aluno pode baixar.
  imports: [SegmentacaoModule],
  controllers: [UploadsController],
  providers: [
    UploadsService,
    ArmazenamentoEmDisco,
    { provide: ARMAZENAMENTO_DE_ARQUIVOS, useExisting: ArmazenamentoEmDisco },
  ],
  // A rotina de manutenção apaga o arquivo do anexo órfão.
  exports: [ARMAZENAMENTO_DE_ARQUIVOS],
})
export class UploadsModule {}
