import {
  applyDecorators,
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import { ApiSecurity } from '@nestjs/swagger';
import { Papel } from '@prisma/client';

import { UsuarioAutenticado } from './tipos';
import { RequisicaoAutenticada } from './requisicao-autenticada';

export const CHAVE_PUBLICO = 'pidge:publico';
export const CHAVE_PAPEIS = 'pidge:papeis';
export const CHAVE_SENHA_PENDENTE = 'pidge:permite-senha-pendente';

/** Dispensa o JwtAuthGuard. Só para login, refresh e os fluxos de senha. */
export const Publico = (): MethodDecorator & ClassDecorator =>
  // `{}` no OpenAPI quer dizer "sem autenticação".
  applyDecorators(SetMetadata(CHAVE_PUBLICO, true), ApiSecurity({}));

/** Restringe a rota aos papéis informados (seção 7 da especificação). */
export const Papeis = (...papeis: Papel[]): MethodDecorator & ClassDecorator =>
  SetMetadata(CHAVE_PAPEIS, papeis);

/**
 * Libera a rota para quem está com `precisaTrocarSenha = true`.
 *
 * A tabela 4.1 diz "em rota que não seja a de troca". Ao pé da letra isso
 * prenderia o usuário: sem `/auth/eu` o layout não sabe montar a tela, e sem
 * `/auth/logout` ele não consegue nem sair da conta. Por decisão de projeto as
 * três rotas são liberadas; todo o resto continua bloqueado.
 */
export const PermiteSenhaPendente = (): MethodDecorator & ClassDecorator =>
  SetMetadata(CHAVE_SENHA_PENDENTE, true);

/** Injeta o usuário resolvido pelo JwtAuthGuard no parâmetro do handler. */
export const UsuarioAtual = createParamDecorator(
  (_dados: unknown, contexto: ExecutionContext): UsuarioAutenticado => {
    const requisicao = contexto
      .switchToHttp()
      .getRequest<RequisicaoAutenticada>();

    if (requisicao.usuario === undefined) {
      // Só acontece se alguém usar @UsuarioAtual() em rota @Publico().
      throw new Error(
        '@UsuarioAtual() exige uma rota protegida pelo JwtAuthGuard.',
      );
    }

    return requisicao.usuario;
  },
);
