import { ConfigService } from '@nestjs/config';
import { CookieOptions } from 'express';

export const NOME_DO_COOKIE_DE_REFRESH = 'pidge_refresh';

/**
 * O cookie só é enviado para as rotas de autenticação — nenhuma outra rota
 * precisa dele, e restringir o caminho reduz a superfície de vazamento.
 */
const CAMINHO_DO_COOKIE = '/api/v1/auth';

/**
 * `httpOnly`, `sameSite=lax` e `secure` conforme a seção 4.
 *
 * `secure` fica desligado fora de produção porque o navegador recusa cookie
 * seguro em `http://localhost`, o que impediria o desenvolvimento local.
 */
export function opcoesDoCookieDeRefresh(
  config: ConfigService,
  expiraEm: Date,
): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.get<string>('NODE_ENV') === 'production',
    path: CAMINHO_DO_COOKIE,
    expires: expiraEm,
  };
}

export function opcoesParaLimparCookie(config: ConfigService): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.get<string>('NODE_ENV') === 'production',
    path: CAMINHO_DO_COOKIE,
  };
}
