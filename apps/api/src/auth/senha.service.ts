import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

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
    return argon2.hash(senha);
  }

  /**
   * Confere a senha contra o hash. Nunca lança: hash malformado no banco
   * devolve `false`, e não um 500.
   */
  async conferir(hash: string, senha: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, senha);
    } catch {
      return false;
    }
  }
}
