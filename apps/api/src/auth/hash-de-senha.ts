import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Argon2Algorithm } from 'node:crypto';

/**
 * Argon2id pelo `node:crypto` (Node >= 24.7), sem binário nativo de terceiros.
 *
 * O pacote `argon2` do npm foi removido porque o Smart App Control do Windows 11
 * bloqueia o `.node` dele, que não é assinado. O formato gravado é o mesmo PHC
 * que o pacote produzia, então hashes antigos continuam conferindo.
 *
 * Funções soltas, e não só o `SenhaService`, porque o seed e a preparação dos
 * e2e precisam gerar hash fora do container do Nest.
 */

// Mesmos parâmetros padrão do pacote `argon2`.
const MEMORIA_EM_KIB = 65536;
const PASSADAS = 3;
const PARALELISMO = 4;
const TAMANHO_DO_SAL = 16;
const TAMANHO_DO_HASH = 32;

/** A única versão do Argon2 que o Node implementa (1.3). */
const VERSAO = 19;

const FORMATO_PHC =
  /^\$(argon2id|argon2i|argon2d)\$v=(\d+)\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

interface Parametros {
  memoria: number;
  passadas: number;
  paralelismo: number;
  tamanho: number;
}

function derivar(
  algoritmo: Argon2Algorithm,
  senha: string,
  sal: Buffer,
  { memoria, passadas, paralelismo, tamanho }: Parametros,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      algoritmo,
      {
        message: senha,
        nonce: sal,
        memory: memoria,
        passes: passadas,
        parallelism: paralelismo,
        tagLength: tamanho,
      },
      (erro, derivado) => {
        if (erro) {
          reject(erro);
        } else {
          resolve(derivado);
        }
      },
    );
  });
}

/** Base64 sem o `=` de preenchimento, como pede o formato PHC. */
function emBase64(dados: Buffer): string {
  return dados.toString('base64').replace(/=+$/, '');
}

/** Hash de uma senha em claro, no formato `$argon2id$v=19$m=…,t=…,p=…$sal$hash`. */
export async function gerarHashDeSenha(senha: string): Promise<string> {
  const sal = randomBytes(TAMANHO_DO_SAL);
  const hash = await derivar('argon2id', senha, sal, {
    memoria: MEMORIA_EM_KIB,
    passadas: PASSADAS,
    paralelismo: PARALELISMO,
    tamanho: TAMANHO_DO_HASH,
  });

  return `$argon2id$v=${VERSAO}$m=${MEMORIA_EM_KIB},t=${PASSADAS},p=${PARALELISMO}$${emBase64(sal)}$${emBase64(hash)}`;
}

/**
 * Confere a senha contra um hash PHC, refazendo a derivação com os parâmetros
 * gravados nele. Hash fora do formato devolve `false`; parâmetros que o Node
 * recusa (memória abaixo do mínimo, por exemplo) lançam.
 */
export async function conferirHashDeSenha(
  hash: string,
  senha: string,
): Promise<boolean> {
  const partes = FORMATO_PHC.exec(hash);

  if (partes === null || Number(partes[2]) !== VERSAO) {
    return false;
  }

  const esperado = Buffer.from(partes[7], 'base64');
  const obtido = await derivar(
    partes[1] as Argon2Algorithm,
    senha,
    Buffer.from(partes[6], 'base64'),
    {
      memoria: Number(partes[3]),
      passadas: Number(partes[4]),
      paralelismo: Number(partes[5]),
      tamanho: esperado.length,
    },
  );

  return timingSafeEqual(obtido, esperado);
}
