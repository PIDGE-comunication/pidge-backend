import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';

import { ConfigService } from '@nestjs/config';

import {
  ArmazenamentoEmDisco,
  resolverPastaDeUploads,
} from './armazenamento-em-disco.service';

const CHAVE = '11111111-1111-4111-8111-111111111111';
const OUTRA = '22222222-2222-4222-8222-222222222222';

describe('ArmazenamentoEmDisco', () => {
  let pasta: string;
  let armazenamento: ArmazenamentoEmDisco;

  beforeEach(async () => {
    pasta = await mkdtemp(join(tmpdir(), 'pidge-uploads-'));
    armazenamento = new ArmazenamentoEmDisco(
      new ConfigService({ UPLOADS_DIR: pasta }),
    );
  });

  afterEach(async () => {
    await rm(pasta, { recursive: true, force: true });
  });

  it('salva e lê de volta o mesmo conteúdo', async () => {
    const conteudo = Buffer.from([0, 1, 2, 250, 255]);

    await armazenamento.salvar(CHAVE, conteudo);

    expect((await armazenamento.ler(CHAVE)).equals(conteudo)).toBe(true);
  });

  it('cria a pasta se ela ainda não existe', async () => {
    const nova = join(pasta, 'ainda', 'nao', 'existe');
    const emPastaNova = new ArmazenamentoEmDisco(
      new ConfigService({ UPLOADS_DIR: nova }),
    );

    await emPastaNova.salvar(CHAVE, Buffer.from('x'));

    expect(await readdir(nova)).toEqual([CHAVE]);
  });

  it('não deixa arquivo temporário para trás', async () => {
    await armazenamento.salvar(CHAVE, Buffer.from('x'));

    expect(await readdir(pasta)).toEqual([CHAVE]);
  });

  it('ler o que não existe lança', async () => {
    await expect(armazenamento.ler(CHAVE)).rejects.toThrow();
  });

  it('remover apaga, e remover de novo não é erro', async () => {
    await armazenamento.salvar(CHAVE, Buffer.from('x'));

    await armazenamento.remover(CHAVE);
    await armazenamento.remover(CHAVE);

    expect(await readdir(pasta)).toEqual([]);
  });

  it('listar devolve só as chaves, ignorando o que não é anexo', async () => {
    await armazenamento.salvar(CHAVE, Buffer.from('x'));
    await armazenamento.salvar(OUTRA, Buffer.from('y'));
    await writeFile(join(pasta, `${CHAVE}.tmp`), 'resto de escrita interrompida');
    await writeFile(join(pasta, 'leia-me.txt'), 'x');

    expect((await armazenamento.listar()).sort()).toEqual([CHAVE, OUTRA]);
  });

  it('listar em pasta que não existe devolve vazio', async () => {
    const semPasta = new ArmazenamentoEmDisco(
      new ConfigService({ UPLOADS_DIR: join(pasta, 'nada-aqui') }),
    );

    expect(await semPasta.listar()).toEqual([]);
  });

  it.each(['../fora', 'a/b', 'nome.pdf', '', `${CHAVE}/..`])(
    'recusa chave que não é uuid: "%s"',
    async (chave) => {
      await expect(armazenamento.salvar(chave, Buffer.from('x'))).rejects.toThrow(
        'Chave de armazenamento inválida',
      );
      await expect(armazenamento.ler(chave)).rejects.toThrow();
      await expect(armazenamento.remover(chave)).rejects.toThrow();
    },
  );
});

describe('resolverPastaDeUploads', () => {
  it('mantém caminho absoluto como veio', () => {
    const absoluto = join(tmpdir(), 'pidge');

    expect(resolverPastaDeUploads(absoluto)).toBe(absoluto);
  });

  it('caminho relativo parte da raiz do repositório, não do cwd', () => {
    const resolvido = resolverPastaDeUploads('dados/anexos');

    expect(isAbsolute(resolvido)).toBe(true);
    expect(resolvido).toBe(
      join(__dirname, '..', '..', '..', '..', 'dados', 'anexos'),
    );
  });

  it.each([undefined, '', '   '])('sem configuração (%p), usa "uploads" na raiz', (valor) => {
    expect(resolverPastaDeUploads(valor)).toBe(
      join(__dirname, '..', '..', '..', '..', 'uploads'),
    );
  });
});
