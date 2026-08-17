import { Module } from '@nestjs/common';

import { CursosController } from './cursos.controller';
import { CursosService } from './cursos.service';

/** Cadastro de cursos. */
@Module({
  controllers: [CursosController],
  providers: [CursosService],
  exports: [CursosService],
})
export class CursosModule {}
