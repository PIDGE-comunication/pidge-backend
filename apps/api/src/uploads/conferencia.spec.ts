import { conferirUploads } from './conferencia';

const anexo = (id: string, comunicadoId: string | null = null) => ({
  id,
  nomeArquivo: `${id}.pdf`,
  comunicadoId,
});

const armazenamento = (chaves: string[]) => ({
  listar: () => Promise.resolve(chaves),
});

describe('conferirUploads', () => {
  it('banco e pasta iguais não acusam nada', async () => {
    const resultado = await conferirUploads(
      [anexo('a'), anexo('b')],
      armazenamento(['b', 'a']),
    );

    expect(resultado).toEqual({
      totalDeAnexos: 2,
      totalDeArquivos: 2,
      anexosSemArquivo: [],
      arquivosSemAnexo: [],
    });
  });

  it('acusa anexo cujo arquivo sumiu — o backup restaurado pela metade', async () => {
    const resultado = await conferirUploads(
      [anexo('a'), anexo('b', 'uuid-comunicado')],
      armazenamento(['a']),
    );

    expect(resultado.anexosSemArquivo).toEqual([anexo('b', 'uuid-comunicado')]);
    expect(resultado.arquivosSemAnexo).toEqual([]);
  });

  it('acusa arquivo que sobrou sem linha no banco', async () => {
    const resultado = await conferirUploads(
      [anexo('a')],
      armazenamento(['z', 'a', 'c']),
    );

    expect(resultado.anexosSemArquivo).toEqual([]);
    expect(resultado.arquivosSemAnexo).toEqual(['c', 'z']);
  });

  it('instalação sem nenhum upload', async () => {
    const resultado = await conferirUploads([], armazenamento([]));

    expect(resultado.totalDeAnexos).toBe(0);
    expect(resultado.totalDeArquivos).toBe(0);
  });
});
