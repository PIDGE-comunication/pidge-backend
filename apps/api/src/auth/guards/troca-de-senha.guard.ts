import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { CHAVE_PUBLICO, CHAVE_SENHA_PENDENTE } from '../decorators';
import { RequisicaoAutenticada } from '../requisicao-autenticada';
import { TrocaDeSenhaObrigatoria } from '../../comum/erros/erros-de-dominio';

/**
 * Tabela 4.1: `precisaTrocarSenha = true` em rota que não seja a de troca
 * responde 403 TROCA_DE_SENHA_OBRIGATORIA.
 *
 * Roda depois do JwtAuthGuard, que é quem coloca o usuário na requisição.
 */
@Injectable()
export class TrocaDeSenhaGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(contexto: ExecutionContext): boolean {
    const alvos = [contexto.getHandler(), contexto.getClass()];

    const dispensado =
      this.reflector.getAllAndOverride<boolean>(CHAVE_PUBLICO, alvos) === true ||
      this.reflector.getAllAndOverride<boolean>(CHAVE_SENHA_PENDENTE, alvos) ===
        true;

    if (dispensado) {
      return true;
    }

    const { usuario } = contexto
      .switchToHttp()
      .getRequest<RequisicaoAutenticada>();

    if (usuario !== undefined && usuario.precisaTrocarSenha) {
      throw new TrocaDeSenhaObrigatoria();
    }

    return true;
  }
}
