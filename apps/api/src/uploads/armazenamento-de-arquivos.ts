/**
 * Onde o conteúdo dos anexos fica guardado.
 *
 * Existe para o resto do sistema não saber se é disco, S3 ou outra coisa. Hoje
 * só há o disco local (`ArmazenamentoEmDisco`); se a produção for para a nuvem,
 * troca-se a implementação e o `useExisting` do `UploadsModule` — nenhum
 * service que injeta o token muda.
 *
 * A chave é sempre o id do `Anexo`. O nome original do arquivo nunca vira
 * caminho: fica só no banco.
 */
export interface ArmazenamentoDeArquivos {
  salvar(chave: string, conteudo: Buffer): Promise<void>;

  /** Lança se a chave não existir. */
  ler(chave: string): Promise<Buffer>;

  /** Remover o que não existe não é erro. */
  remover(chave: string): Promise<void>;

  /** Todas as chaves guardadas. Usado pela conferência de integridade. */
  listar(): Promise<string[]>;
}

/** Token de injeção: a interface some em runtime. */
export const ARMAZENAMENTO_DE_ARQUIVOS = Symbol('ArmazenamentoDeArquivos');
