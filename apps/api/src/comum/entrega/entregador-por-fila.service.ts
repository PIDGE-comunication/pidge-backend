import { Injectable } from '@nestjs/common';
import { TipoDeCredencial } from '@prisma/client';

import {
  DestinatarioDeCredencial,
  EntregadorDeCredenciais,
} from './entregador-de-credenciais';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Registra a credencial como pendente de entrega pelo Super Admin.
 *
 * **Não guarda a senha nem o token.** Só quem precisa receber e de que tipo. O
 * SA resolve gerando uma credencial nova em `POST /usuarios/:id/resetar-senha`,
 * lendo o valor na tela e entregando em mãos.
 *
 * É o caminho principal porque a escola é uma ETEC: o e-mail institucional é do
 * Centro Paula Souza, cujo SPF é `-all`, então o servidor da escola não pode
 * enviar como `@cps.sp.gov.br`. Ver docs/pendencias-tecnicas.md, item 2.
 */
@Injectable()
export class EntregadorPorFila implements EntregadorDeCredenciais {
  constructor(private readonly prisma: PrismaService) {}

  async entregarTokenDeRedefinicao(
    destinatario: DestinatarioDeCredencial,
  ): Promise<void> {
    await this.registrar(
      destinatario,
      TipoDeCredencial.REDEFINICAO_DE_SENHA,
    );
  }

  async entregarSenhaProvisoria(
    destinatario: DestinatarioDeCredencial,
  ): Promise<void> {
    await this.registrar(destinatario, TipoDeCredencial.SENHA_PROVISORIA);
  }

  /**
   * Uma pendência aberta por pessoa e tipo. Pedir "esqueci minha senha" três
   * vezes não deve encher a fila do SA com três linhas iguais.
   */
  private async registrar(
    destinatario: DestinatarioDeCredencial,
    tipo: TipoDeCredencial,
  ): Promise<void> {
    const aberta = await this.prisma.entregaPendente.findFirst({
      where: { usuarioId: destinatario.usuarioId, tipo, entregueEm: null },
      select: { id: true },
    });

    if (aberta !== null) {
      return;
    }

    await this.prisma.entregaPendente.create({
      data: { usuarioId: destinatario.usuarioId, tipo },
    });
  }
}
