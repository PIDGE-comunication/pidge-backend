import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Papel } from '@prisma/client';

import { CHAVE_PAPEIS } from '../decorators';
import { RequisicaoAutenticada } from '../requisicao-autenticada';
import { SemPermissao } from '../../comum/erros/erros-de-dominio';

/**
 * Segundo guard da cascata (o `RolesGuard` da seção 4).
 * Rota sem `@Papeis(...)` é liberada para qualquer usuário autenticado.
 */
@Injectable()
export class PapeisGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(contexto: ExecutionContext): boolean {
    const permitidos = this.reflector.getAllAndOverride<Papel[]>(CHAVE_PAPEIS, [
      contexto.getHandler(),
      contexto.getClass(),
    ]);

    if (permitidos === undefined || permitidos.length === 0) {
      return true;
    }

    const { usuario } = contexto
      .switchToHttp()
      .getRequest<RequisicaoAutenticada>();

    if (usuario === undefined || !permitidos.includes(usuario.papel)) {
      throw new SemPermissao();
    }

    return true;
  }
}
