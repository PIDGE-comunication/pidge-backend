import { Global, Module } from '@nestjs/common';

import { ENTREGADOR_DE_CREDENCIAIS } from './entregador-de-credenciais';
import { EntregadorPorLog } from './entregador-por-log.service';

/**
 * Quando o provedor de e-mail for escolhido, basta trocar o `useClass` por uma
 * implementação que envie de verdade — nenhum service que injeta o token muda.
 */
@Global()
@Module({
  providers: [{ provide: ENTREGADOR_DE_CREDENCIAIS, useClass: EntregadorPorLog }],
  exports: [ENTREGADOR_DE_CREDENCIAIS],
})
export class EntregaModule {}
