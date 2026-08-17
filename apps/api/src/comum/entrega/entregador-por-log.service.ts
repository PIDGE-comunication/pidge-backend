import { Injectable, Logger } from '@nestjs/common';

import {
  DestinatarioDeCredencial,
  EntregadorDeCredenciais,
} from './entregador-de-credenciais';

/**
 * Entrega de mentira: escreve a credencial no log.
 *
 * Serve para desenvolvimento e teste. Em produção significa que quem lê o log
 * assume qualquer conta — por isso o aviso alto no bootstrap.
 */
@Injectable()
export class EntregadorPorLog implements EntregadorDeCredenciais {
  private readonly logger = new Logger(EntregadorPorLog.name);

  async entregarTokenDeRedefinicao(
    destinatario: DestinatarioDeCredencial,
    token: string,
  ): Promise<void> {
    this.logger.warn(
      `[ENTREGA SIMULADA] token de redefinição de ${destinatario.email}: ${token}`,
    );
  }

  async entregarSenhaProvisoria(
    destinatario: DestinatarioDeCredencial,
    senha: string,
  ): Promise<void> {
    this.logger.warn(
      `[ENTREGA SIMULADA] senha provisória de ${destinatario.email}: ${senha}`,
    );
  }
}
