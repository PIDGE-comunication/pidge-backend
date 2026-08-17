import { createHash, randomBytes } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';

import { PayloadDoToken } from './tipos';
import { RelogioService } from '../comum/relogio/relogio.service';

const BYTES_DO_TOKEN_OPACO = 48;
const MILISSEGUNDOS_POR_DIA = 24 * 60 * 60 * 1000;
const MILISSEGUNDOS_POR_MINUTO = 60 * 1000;

export interface TokenOpaco {
  /** Valor entregue ao cliente. Só existe em memória, nunca é persistido. */
  valor: string;
  /** O que vai para o banco. */
  hash: string;
  expiraEm: Date;
}

/**
 * Emissão e verificação de tokens.
 *
 * O access token é um JWT assinado (15 min, seção 4). O refresh token e o token
 * de redefinição de senha são strings opacas aleatórias: o banco guarda só o
 * SHA-256 delas. SHA-256 basta aqui — são 384 bits de entropia, não há o que
 * adivinhar. Argon2 é para senha escolhida por gente.
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly relogio: RelogioService,
  ) {}

  async assinarAccessToken(payload: PayloadDoToken): Promise<string> {
    return this.jwt.signAsync(payload);
  }

  /** Lança se o token for inválido ou estiver expirado. */
  async lerAccessToken(token: string): Promise<PayloadDoToken> {
    return this.jwt.verifyAsync<PayloadDoToken>(token);
  }

  gerarRefreshToken(): TokenOpaco {
    const dias = Number(this.config.get<string>('REFRESH_EXPIRACAO_DIAS', '7'));
    return this.gerarTokenOpaco(dias * MILISSEGUNDOS_POR_DIA);
  }

  gerarTokenDeRedefinicao(): TokenOpaco {
    const minutos = Number(
      this.config.get<string>('REDEFINICAO_SENHA_EXPIRACAO_MINUTOS', '60'),
    );
    return this.gerarTokenOpaco(minutos * MILISSEGUNDOS_POR_MINUTO);
  }

  /** Mesma função usada na emissão e na conferência. */
  hashDe(valor: string): string {
    return createHash('sha256').update(valor).digest('hex');
  }

  private gerarTokenOpaco(duracaoEmMs: number): TokenOpaco {
    const valor = randomBytes(BYTES_DO_TOKEN_OPACO).toString('base64url');

    return {
      valor,
      hash: this.hashDe(valor),
      expiraEm: new Date(this.relogio.agora().getTime() + duracaoEmMs),
    };
  }
}
