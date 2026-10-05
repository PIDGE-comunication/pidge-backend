import { randomInt } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { conferirHashDeSenha, gerarHashDeSenha } from './hash-de-senha';

/**
 * Alfabeto sem os caracteres que se confundem quando a senha é lida em voz alta
 * ou copiada de um papel: O/0, I/l/1, S/5.
 */
const ALFABETO = 'ABCDEFGHJKMNPQRTUVWXYZ2346789';
const TAMANHO_DA_SENHA_PROVISORIA = 10;

/**
 * Hash e verificação de senha.
 *
 * Existe como service para que o algoritmo fique em um lugar só e para que os
 * testes possam substituí-lo — argon2 é propositalmente lento.
 */
@Injectable()
export class SenhaService {
  /** Hash de uma senha em claro. */
  async gerarHash(senha: string): Promise<string> {
    return gerarHashDeSenha(senha);
  }

  /**
   * Confere a senha contra o hash. Nunca lança: hash malformado no banco
   * devolve `false`, e não um 500.
   */
  async conferir(hash: string, senha: string): Promise<boolean> {
    try {
      return await conferirHashDeSenha(hash, senha);
    } catch {
      return false;
    }
  }

  /**
   * Senha provisória para contas criadas pelo Super Admin (§5.2).
   *
   * Aleatória por `randomInt`, não por `Math.random`. Quem recebe é obrigado a
   * trocar no primeiro acesso, então ela só precisa resistir ao tempo entre a
   * emissão e a troca — e ser legível o bastante para ser ditada.
   */
  gerarSenhaProvisoria(): string {
    let senha = '';

    for (let i = 0; i < TAMANHO_DA_SENHA_PROVISORIA; i += 1) {
      senha += ALFABETO[randomInt(ALFABETO.length)];
    }

    return senha;
  }
}
