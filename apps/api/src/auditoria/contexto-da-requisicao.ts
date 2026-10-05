import { AsyncLocalStorage } from 'node:async_hooks';

import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

interface ContextoDaRequisicao {
  ip: string | null;
}

const contexto = new AsyncLocalStorage<ContextoDaRequisicao>();

/**
 * IP de quem fez a requisição em andamento, ou `null` fora de uma requisição
 * (seed, script, teste unitário).
 *
 * Existe para o `LogAuditoria` gravar o IP sem que cada service precise
 * recebê-lo por parâmetro: o log é escrito lá no fundo, dentro da transação de
 * quem faz a escrita, a várias chamadas de distância do controller.
 */
export function ipDaRequisicao(): string | null {
  return contexto.getStore()?.ip ?? null;
}

/** Abre o contexto no começo de cada requisição. Registrado no `AppModule`. */
@Injectable()
export class ContextoDaRequisicaoMiddleware implements NestMiddleware {
  use(requisicao: Request, _resposta: Response, proximo: NextFunction): void {
    contexto.run({ ip: requisicao.ip ?? null }, proximo);
  }
}
