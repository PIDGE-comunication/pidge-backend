import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';

import { erroDeValidacao } from './comum/validacao/erros-de-validacao';

/**
 * Tudo que se aplica à aplicação depois de criada. `main.ts` e os e2e usam esta
 * mesma função, para o teste exercitar a configuração que vai para produção.
 */
export function configurarAplicacao(app: NestExpressApplication): void {
  const config = app.get(ConfigService);

  // Quantos proxies de confiança há na frente. Com zero, `X-Forwarded-For` é
  // ignorado: senão qualquer cliente escolheria o próprio IP, driblando o
  // limite de tentativas e falsificando o IP da auditoria.
  app.set('trust proxy', Number(config.get<string>('PROXIES_CONFIAVEIS', '0')));

  // Sem includeSubDomains: a escola pode ter outros sites no mesmo domínio, e
  // o navegador passaria um ano recusando os que não têm HTTPS.
  app.use(helmet({ strictTransportSecurity: { includeSubDomains: false } }));
  app.setGlobalPrefix('api/v1');

  // O refresh token chega em cookie httpOnly (seção 4).
  app.use(cookieParser());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: erroDeValidacao,
    }),
  );

  app.enableCors({
    origin: config.get<string>('CORS_ORIGIN', 'http://localhost:3000'),
    // O refresh token trafega em cookie httpOnly (seção 4 da especificação).
    credentials: true,
  });
}
