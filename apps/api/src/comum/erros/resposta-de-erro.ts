import { DetalhesDoErro } from './erro-de-dominio';

/** Corpo de erro da seção 4 da especificação. */
export interface RespostaDeErro {
  statusCode: number;
  codigo: string;
  mensagem: string;
  detalhes: DetalhesDoErro | null;
  timestamp: string;
  caminho: string;
}
