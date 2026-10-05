import { Global, Module } from '@nestjs/common';

import { NotificacoesController } from './notificacoes.controller';
import { NotificacoesService } from './notificacoes.service';

/**
 * Notificações do usuário (§5.10).
 *
 * `@Global` pelo mesmo motivo do `AuditoriaModule`: publicação, dispensa,
 * conflito e autorização notificam, e este módulo não depende de nenhum deles.
 */
@Global()
@Module({
  controllers: [NotificacoesController],
  providers: [NotificacoesService],
  exports: [NotificacoesService],
})
export class NotificacoesModule {}
