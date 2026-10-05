import { Module } from '@nestjs/common';

import { AutorizacaoDoComunicadoController } from './autorizacao-do-comunicado.controller';
import { AutorizacoesController } from './autorizacoes.controller';
import { AutorizacoesService } from './autorizacoes.service';
import { ComunicadosModule } from '../comunicados/comunicados.module';
import { ConflitosModule } from '../conflitos/conflitos.module';

/** Fluxo de autorização de publicações do grêmio (§5.6). */
@Module({
  // `ComunicadosModule` traz a máquina de estados e o preview do comunicado;
  // `ConflitosModule`, os conflitos que o revisor precisa ver antes de decidir.
  imports: [ComunicadosModule, ConflitosModule],
  controllers: [AutorizacoesController, AutorizacaoDoComunicadoController],
  providers: [AutorizacoesService],
  // O painel do Super Admin mostra o começo da fila (§5.11).
  exports: [AutorizacoesService],
})
export class AutorizacoesModule {}
