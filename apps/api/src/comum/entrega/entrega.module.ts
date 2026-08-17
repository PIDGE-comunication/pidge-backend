import { Global, Module } from '@nestjs/common';

import { ENTREGADOR_DE_CREDENCIAIS } from './entregador-de-credenciais';
import { EntregadorPorFila } from './entregador-por-fila.service';

/**
 * Caminho de entrega de credenciais.
 *
 * Hoje é a fila do Super Admin, porque a escola não pode enviar e-mail pelo
 * domínio do Centro Paula Souza. Se a TI do CPS liberar o envio, basta um
 * `EntregadorPorMicrosoftGraph` e a troca do `useClass` — nenhum service que
 * injeta o token muda.
 */
@Global()
@Module({
  providers: [
    EntregadorPorFila,
    { provide: ENTREGADOR_DE_CREDENCIAIS, useExisting: EntregadorPorFila },
  ],
  exports: [ENTREGADOR_DE_CREDENCIAIS],
})
export class EntregaModule {}
