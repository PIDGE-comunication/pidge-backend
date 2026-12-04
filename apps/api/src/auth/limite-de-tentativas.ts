import { ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerGuard } from '@nestjs/throttler';
import type {
  ThrottlerLimitDetail,
  ThrottlerModuleOptions,
} from '@nestjs/throttler';

import { MuitasTentativas } from '../comum/erros/erros-de-dominio';

const UM_MINUTO = 60_000;

/** Padrões decididos em 24/11/2026. Cada um se ajusta pelo `.env`. */
const PADRAO_POR_IDENTIFICADOR = 5;
const PADRAO_POR_IP = 100;

/**
 * "Este IP tentando esta conta". O identificador é normalizado — `20260001`,
 * ` 20260001 ` e `ADMIN@x` / `admin@x` são a mesma conta — para o limite não ser
 * contornado trocando caixa ou espaço.
 */
export function chavePorIdentificador(requisicao: {
  ip?: string;
  body?: unknown;
}): string {
  const corpo = requisicao.body as { identificador?: unknown } | undefined;
  const identificador =
    typeof corpo?.identificador === 'string'
      ? corpo.identificador.trim().toLowerCase()
      : '';

  return `${requisicao.ip ?? 'sem-ip'}|${identificador}`;
}

function inteiroPositivo(bruto: string | undefined, padrao: number): number {
  const valor = bruto === undefined ? NaN : Number(bruto);
  return Number.isInteger(valor) && valor > 0 ? valor : padrao;
}

/**
 * Limite de tentativas no login e no "esqueci a senha" (decidido em
 * 24/11/2026). Dois limites, por minuto:
 *
 * - **por IP + identificador** (5): é o que barra a força bruta. As matrículas
 *   são sequenciais, então adivinhar a conta é fácil; adivinhar a senha, não.
 * - **por IP** (100): teto folgado. Limitar só por IP trancaria o laboratório
 *   inteiro, porque a sala sai pela mesma conexão da escola.
 *
 * A conta nunca é bloqueada — senão qualquer um trancaria o colega errando a
 * senha dele de propósito. O contador fica em memória: a API roda numa
 * instância só.
 */
export function opcoesDoLimite(config: ConfigService): ThrottlerModuleOptions {
  return {
    throttlers: [
      {
        name: 'porIdentificador',
        ttl: UM_MINUTO,
        limit: inteiroPositivo(
          config.get<string>('LOGIN_LIMITE_POR_IDENTIFICADOR'),
          PADRAO_POR_IDENTIFICADOR,
        ),
        getTracker: (requisicao) => chavePorIdentificador(requisicao),
      },
      {
        name: 'porIp',
        ttl: UM_MINUTO,
        limit: inteiroPositivo(
          config.get<string>('LOGIN_LIMITE_POR_IP'),
          PADRAO_POR_IP,
        ),
      },
    ],
  };
}

/**
 * O guard do throttler, respondendo no formato de erro do sistema
 * (`429 MUITAS_TENTATIVAS`) em vez da `HttpException` genérica dele. Usado
 * só nas rotas públicas de credencial, não globalmente.
 */
@Injectable()
export class LimiteDeTentativasGuard extends ThrottlerGuard {
  protected override async throwThrottlingException(
    _contexto: ExecutionContext,
    detalhe: ThrottlerLimitDetail,
  ): Promise<void> {
    const segundos = Math.max(
      1,
      Math.ceil(detalhe.timeToBlockExpire || detalhe.timeToExpire),
    );

    throw new MuitasTentativas(undefined, { tenteNovamenteEmSegundos: segundos });
  }
}
