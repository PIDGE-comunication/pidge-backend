import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { AuthService } from '../auth.service';
import { CHAVE_PUBLICO } from '../decorators';
import { RequisicaoAutenticada } from '../requisicao-autenticada';
import { TokenService } from '../token.service';
import { CredenciaisInvalidas } from '../../comum/erros/erros-de-dominio';

const PREFIXO_BEARER = 'Bearer ';

/**
 * Primeiro guard da cascata da seção 4.
 *
 * Valida o access token e resolve o usuário no banco, anexando-o à requisição
 * para o `@UsuarioAtual()` e para os guards seguintes.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly auth: AuthService,
  ) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const ehPublico = this.reflector.getAllAndOverride<boolean>(
      CHAVE_PUBLICO,
      [contexto.getHandler(), contexto.getClass()],
    );

    if (ehPublico === true) {
      return true;
    }

    const requisicao = contexto
      .switchToHttp()
      .getRequest<RequisicaoAutenticada>();

    const token = this.extrairToken(requisicao.headers.authorization);
    if (token === null) {
      throw new CredenciaisInvalidas('Autenticação obrigatória.');
    }

    let sub: string;
    try {
      ({ sub } = await this.tokens.lerAccessToken(token));
    } catch {
      throw new CredenciaisInvalidas('Sessão ausente ou expirada.');
    }

    requisicao.usuario = await this.auth.carregarAutenticado(sub);

    return true;
  }

  private extrairToken(cabecalho: string | undefined): string | null {
    if (cabecalho === undefined || !cabecalho.startsWith(PREFIXO_BEARER)) {
      return null;
    }

    const token = cabecalho.slice(PREFIXO_BEARER.length).trim();
    return token.length > 0 ? token : null;
  }
}
