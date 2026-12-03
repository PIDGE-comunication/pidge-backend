/** Os tipos da tabela da §5.10. */
export const TIPOS_DE_NOTIFICACAO = [
  'AUTORIZACAO_SOLICITADA',
  'AUTORIZACAO_APROVADA',
  'AUTORIZACAO_RECUSADA',
  'CONFLITO_DETECTADO',
  'CONFLITO_RESOLVIDO',
  'DISPENSA_REGISTRADA',
  'COMUNICADO_OBRIGATORIO',
  // Decididos em 24/11/2026 (§5.10.1): o evento que o aluno tinha na agenda
  // foi cancelado, ou mudou de data, horário ou local.
  'EVENTO_CANCELADO',
  'EVENTO_ALTERADO',
] as const;

export type TipoDeNotificacao = (typeof TIPOS_DE_NOTIFICACAO)[number];

/** De que entidade a notificação fala. */
export type EntidadeDaNotificacao =
  | 'Comunicado'
  | 'Conflito'
  | 'SolicitacaoAutorizacao';

/** Para onde a notificação leva e de que ela fala. Sai sempre de `ALVOS`. */
export interface AlvoDaNotificacao {
  /** Rota do front (§8) para onde o clique leva. */
  linkRelativo: string | null;
  entidade: EntidadeDaNotificacao | null;
  entidadeId: string | null;
}

/** O que quem dispara a notificação informa. */
export interface ConteudoDaNotificacao extends AlvoDaNotificacao {
  tipo: TipoDeNotificacao;
  titulo: string;
  mensagem: string;
}

/** Item de `GET /notificacoes` (§5.10). */
export class NotificacaoDaResposta {
  id!: string;
  tipo!: string;
  titulo!: string;
  mensagem!: string;
  linkRelativo!: string | null;
  /** `Comunicado`, `Conflito` ou `SolicitacaoAutorizacao`; nulo se não fala de nada. */
  entidade!: string | null;
  entidadeId!: string | null;
  lidaEm!: Date | null;
  criadoEm!: Date;
}

/** Resposta de `POST /notificacoes/marcar-todas-lidas`. */
export class NotificacoesMarcadas {
  marcadas!: number;
}

/** Resposta de `GET /notificacoes/contagem`. */
export class ContagemDeNotificacoes {
  naoLidas!: number;
}

/**
 * Para onde cada notificação aponta, nas rotas do front da §8.
 *
 * O link do conflito carrega o id na query porque o front só tem a página de
 * lista. Achar a notificação de uma entidade **não** passa mais pelo link —
 * desde 24/11/2026 ela guarda `entidade` e `entidadeId` (ver `ALVOS`).
 */
export const LINKS = {
  comunicado: (id: string): string => `/comunicados/${id}`,
  participantes: (id: string): string => `/comunicados/${id}/participantes`,
  conflito: (id: string): string => `/conflitos?conflito=${id}`,
  autorizacao: (id: string): string => `/autorizacoes/${id}`,
  agenda: (): string => '/agenda',
} as const;

/**
 * Link **e** entidade de cada notificação, num lugar só. Quem notifica espalha
 * um destes no conteúdo: `{ tipo, titulo, mensagem, ...ALVOS.comunicado(id) }`.
 */
export const ALVOS = {
  comunicado: (id: string): AlvoDaNotificacao => ({
    linkRelativo: LINKS.comunicado(id),
    entidade: 'Comunicado',
    entidadeId: id,
  }),
  participantes: (id: string): AlvoDaNotificacao => ({
    linkRelativo: LINKS.participantes(id),
    entidade: 'Comunicado',
    entidadeId: id,
  }),
  /** O evento saiu da agenda: o link leva à agenda, mas a entidade é o comunicado. */
  agendaDoComunicado: (id: string): AlvoDaNotificacao => ({
    linkRelativo: LINKS.agenda(),
    entidade: 'Comunicado',
    entidadeId: id,
  }),
  conflito: (id: string): AlvoDaNotificacao => ({
    linkRelativo: LINKS.conflito(id),
    entidade: 'Conflito',
    entidadeId: id,
  }),
  autorizacao: (id: string): AlvoDaNotificacao => ({
    linkRelativo: LINKS.autorizacao(id),
    entidade: 'SolicitacaoAutorizacao',
    entidadeId: id,
  }),
} as const;
