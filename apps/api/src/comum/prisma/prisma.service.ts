import {
  INestApplication,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Único ponto de acesso ao banco. Nenhum controller fala com o Prisma direto —
 * só services, via injeção deste provider.
 */
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log('Conectado ao PostgreSQL.');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * Fecha a aplicação quando o processo está encerrando.
   *
   * O hook `beforeExit` do próprio PrismaClient deixou de existir no engine de
   * biblioteca (Prisma 5+), então quem escuta é o processo. O `$disconnect` em si
   * fica a cargo do `onModuleDestroy`, disparado pelo ciclo de vida do Nest.
   */
  enableShutdownHooks(app: INestApplication): void {
    process.on('beforeExit', () => {
      void app.close();
    });
  }
}
