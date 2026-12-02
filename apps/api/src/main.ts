import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from './app.module';
import { exigirAmbienteValido } from './comum/ambiente/validar-ambiente';
import { PrismaService } from './comum/prisma/prisma.service';
import { configurarAplicacao } from './configurar-aplicacao';

async function bootstrap(): Promise<void> {
  // O import do AppModule já carregou o .env em process.env. Não se usa o
  // `validate` do ConfigModule porque ele congela os valores nesse momento, e
  // os e2e ajustam variáveis depois.
  exigirAmbienteValido(process.env);

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(ConfigService);

  configurarAplicacao(app);

  app.enableShutdownHooks();
  app.get(PrismaService).enableShutdownHooks(app);

  await app.listen(config.get<number>('API_PORT', 3333));
}

bootstrap().catch((erro: unknown) => {
  console.error(erro instanceof Error ? erro.message : erro);
  process.exit(1);
});
