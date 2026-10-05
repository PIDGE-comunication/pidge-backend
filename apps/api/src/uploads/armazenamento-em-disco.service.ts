import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';

import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { ArmazenamentoDeArquivos } from './armazenamento-de-arquivos';

/** Raiz do repositório, a mesma base do `.env` (ver `app.module.ts`). */
const RAIZ_DO_REPOSITORIO = join(__dirname, '..', '..', '..', '..');

const PASTA_PADRAO = 'uploads';

/** A chave é o id do anexo; qualquer outra coisa poderia sair da pasta. */
const CHAVE_VALIDA =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SUFIXO_TEMPORARIO = '.tmp';

/**
 * Resolve `UPLOADS_DIR`. Caminho relativo parte da raiz do repositório, e não
 * do diretório de onde o processo foi iniciado — senão `pnpm dev`, os testes e
 * o script de conferência olhariam para pastas diferentes.
 */
export function resolverPastaDeUploads(configurado: string | undefined): string {
  const pasta =
    configurado === undefined || configurado.trim() === ''
      ? PASTA_PADRAO
      : configurado.trim();

  return isAbsolute(pasta) ? pasta : resolve(RAIZ_DO_REPOSITORIO, pasta);
}

/**
 * Anexos em uma pasta do servidor.
 *
 * **A pasta precisa entrar no backup junto com o banco**: o banco guarda só o
 * registro do anexo, e sem o arquivo o registro aponta para o nada. Ver
 * docs/pendencias-tecnicas.md, item 14.
 */
@Injectable()
export class ArmazenamentoEmDisco implements ArmazenamentoDeArquivos {
  private readonly pasta: string;

  constructor(config: ConfigService) {
    this.pasta = resolverPastaDeUploads(config.get<string>('UPLOADS_DIR'));
  }

  async salvar(chave: string, conteudo: Buffer): Promise<void> {
    const destino = this.caminho(chave);

    await mkdir(this.pasta, { recursive: true });

    // Grava com outro nome e renomeia: se o processo cair no meio da escrita,
    // não sobra um arquivo pela metade com cara de anexo válido.
    const temporario = `${destino}${SUFIXO_TEMPORARIO}`;
    await writeFile(temporario, conteudo);
    await rename(temporario, destino);
  }

  async ler(chave: string): Promise<Buffer> {
    return readFile(this.caminho(chave));
  }

  async remover(chave: string): Promise<void> {
    await rm(this.caminho(chave), { force: true });
  }

  async listar(): Promise<string[]> {
    try {
      const nomes = await readdir(this.pasta);
      return nomes.filter((nome) => CHAVE_VALIDA.test(nome));
    } catch (erro) {
      // Pasta que ainda não existe é só uma instalação sem nenhum upload.
      if ((erro as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw erro;
    }
  }

  private caminho(chave: string): string {
    if (!CHAVE_VALIDA.test(chave)) {
      throw new Error(`Chave de armazenamento inválida: ${chave}`);
    }

    return join(this.pasta, chave);
  }
}
