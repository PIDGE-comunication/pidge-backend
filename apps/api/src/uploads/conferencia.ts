import type { ArmazenamentoDeArquivos } from './armazenamento-de-arquivos';

export interface AnexoSemArquivo {
  id: string;
  nomeArquivo: string;
  comunicadoId: string | null;
}

export interface ResultadoDaConferencia {
  totalDeAnexos: number;
  totalDeArquivos: number;
  /** Linha no banco sem arquivo: o anexo não abre. É o caso grave. */
  anexosSemArquivo: AnexoSemArquivo[];
  /** Arquivo sem linha no banco: só ocupa espaço. Pode ser apagado. */
  arquivosSemAnexo: string[];
}

/**
 * Compara o que o banco diz que existe com o que está no armazenamento.
 *
 * Serve para duas coisas: conferir se um backup restaurado está inteiro — banco
 * e pasta são restaurados separadamente e podem ser de momentos diferentes — e
 * achar arquivo que sobrou de um upload interrompido.
 */
export async function conferirUploads(
  anexos: AnexoSemArquivo[],
  armazenamento: Pick<ArmazenamentoDeArquivos, 'listar'>,
): Promise<ResultadoDaConferencia> {
  const arquivos = await armazenamento.listar();

  const noDisco = new Set(arquivos);
  const noBanco = new Set(anexos.map((anexo) => anexo.id));

  return {
    totalDeAnexos: anexos.length,
    totalDeArquivos: arquivos.length,
    anexosSemArquivo: anexos.filter((anexo) => !noDisco.has(anexo.id)),
    arquivosSemAnexo: arquivos.filter((chave) => !noBanco.has(chave)).sort(),
  };
}
