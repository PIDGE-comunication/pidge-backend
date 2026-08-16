import { Module } from '@nestjs/common';

import { PrismaModule } from './prisma/prisma.module';
import { RelogioModule } from './relogio/relogio.module';

/**
 * Infraestrutura compartilhada: Prisma, relógio, filtros e pipes.
 * Ambos os submódulos são `@Global`, então basta importar este uma vez no AppModule.
 */
@Module({
  imports: [PrismaModule, RelogioModule],
  exports: [PrismaModule, RelogioModule],
})
export class ComumModule {}
