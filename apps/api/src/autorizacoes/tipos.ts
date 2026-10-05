import {
  NivelObrig,
  StatusComunicado,
  StatusSolicitacao,
} from '@prisma/client';

import type { ComunicadoDetalhado } from '../comunicados/tipos';
import type { ConflitoPotencial } from '../conflitos/tipos';

interface PessoaResumida {
  id: string;
  nome: string;
}

/** Solicitação de autorização: item da fila do Super Admin (§5.6). */
export interface SolicitacaoDaResposta {
  id: string;
  status: StatusSolicitacao;
  /**
   * O texto do Super Admin: obrigatório na recusa, opcional na aprovação
   * (é onde a `observacao` de `/aprovar` fica guardada).
   */
  parecer: string | null;
  solicitadoEm: Date;
  revisadoEm: Date | null;
  solicitante: PessoaResumida;
  revisor: PessoaResumida | null;
  comunicado: {
    id: string;
    titulo: string;
    nivel: NivelObrig;
    status: StatusComunicado;
    inicioEvento: Date | null;
    fimEvento: Date | null;
    autor: PessoaResumida;
  };
}

/** `GET /autorizacoes/:id`: a solicitação e o que o revisor precisa para decidir. */
export interface SolicitacaoDetalhada extends SolicitacaoDaResposta {
  /** O comunicado inteiro, como em `GET /comunicados/:id`. Nulo se foi excluído. */
  preview: ComunicadoDetalhado | null;
  /** O que a publicação encontraria hoje, se o comunicado fosse publicado. */
  conflitos: ConflitoPotencial[];
}

/** Resposta de `GET /autorizacoes/contagem`. */
export interface ContagemDeAutorizacoes {
  pendentes: number;
}
