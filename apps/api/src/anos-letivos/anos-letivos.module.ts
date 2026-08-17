import { Module } from '@nestjs/common';

import { AnosLetivosController } from './anos-letivos.controller';
import { AnosLetivosService } from './anos-letivos.service';

/**
 * Ano letivo da escola.
 *
 * Não está na lista de módulos da seção 9 da especificação: nasceu da decisão
 * sobre o item 2 da seção 10, quando `PerfilAluno` passou a ter uma linha por
 * ano e o sistema precisou saber em que ano a escola está.
 */
@Module({
  controllers: [AnosLetivosController],
  providers: [AnosLetivosService],
  exports: [AnosLetivosService],
})
export class AnosLetivosModule {}
