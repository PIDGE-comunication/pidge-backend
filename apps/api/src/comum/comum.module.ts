import { Module } from '@nestjs/common';

import { EntregaModule } from './entrega/entrega.module';
import { PrismaModule } from './prisma/prisma.module';
import { RelogioModule } from './relogio/relogio.module';

/**
 * Infraestrutura compartilhada: Prisma, relógio, entrega de credenciais,
 * filtros e pipes. Todos os submódulos são `@Global`, então basta importar
 * este uma vez no AppModule.
 */
@Module({
  imports: [PrismaModule, RelogioModule, EntregaModule],
  exports: [PrismaModule, RelogioModule, EntregaModule],
})
export class ComumModule {}
