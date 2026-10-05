/** Os tipos da tabela da §5.10. */
export const TIPOS_DE_NOTIFICACAO = [
  'AUTORIZACAO_SOLICITADA',
  'AUTORIZACAO_APROVADA',
  'AUTORIZACAO_RECUSADA',
  'CONFLITO_DETECTADO',
  'CONFLITO_RESOLVIDO',
  'DISPENSA_REGISTRADA',
  'COMUNICADO_OBRIGATORIO',
] as const;

export type TipoDeNotificacao = (typeof TIPOS_DE_NOTIFICACAO)[number];

/** O que quem dispara a notificação informa. */
export interface ConteudoDaNotificacao {
  tipo: TipoDeNotificacao;
  titulo: string;
  mensagem: string;
  /** Rota do front (§8) para onde o clique leva. */
  linkRelativo: string | null;
}

/** Item de `GET /notificacoes` (§5.10). */
export interface NotificacaoDaResposta {
  id: string;
  tipo: string;
  titulo: string;
  mensagem: string;
  linkRelativo: string | null;
  lidaEm: Date | null;
  criadoEm: Date;
}

/** Resposta de `GET /notificacoes/contagem`. */
export interface ContagemDeNotificacoes {
  naoLidas: number;
}

/**
 * Para onde cada notificação aponta, nas rotas do front da §8.
 *
 * O link do conflito carrega o id na query porque o front só tem a página de
 * lista — e porque é por ele que `POST /conflitos/:id/ciente` acha a
 * notificação a marcar: `Notificacao` não guarda de que entidade ela fala.
 */
export const LINKS = {
  comunicado: (id: string): string => `/comunicados/${id}`,
  participantes: (id: string): string => `/comunicados/${id}/participantes`,
  conflito: (id: string): string => `/conflitos?conflito=${id}`,
  autorizacao: (id: string): string => `/autorizacoes/${id}`,
} as const;
