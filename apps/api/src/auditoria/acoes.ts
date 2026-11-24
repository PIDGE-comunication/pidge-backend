/**
 * As escritas que gravam `LogAuditoria`. Decidido em 05/10/2026 (§5.11.1): as
 * escritas sensíveis, e não toda escrita do sistema.
 *
 * Ficam de fora, de propósito: edição de comunicado, marcar e desmarcar agenda,
 * leitura, uploads, cursos, anos letivos e login. Acrescentar uma ação é pôr o
 * nome aqui e chamar `AuditoriaService.registrar` na transação da escrita.
 */
export const ACOES_DE_AUDITORIA = [
  // Acesso (24/11/2026). Só a falha com conta existente: senha errada ou conta
  // desativada. Identificador que não existe é ruído, e o limite de
  // tentativas (429) já cuida dele.
  'LOGIN_FALHOU',

  // Contas (§5.2)
  'USUARIO_CRIADO',
  'USUARIO_ATUALIZADO',
  'USUARIO_CREDENCIAIS_ALTERADAS',
  'USUARIO_SENHA_RESETADA',
  'USUARIO_STATUS_ALTERADO',
  'USUARIO_EXCLUIDO',
  'USUARIOS_IMPORTADOS',

  // Comunicados (§5.4 e §6.2)
  'COMUNICADO_PUBLICADO',
  'COMUNICADO_DESPUBLICADO',
  'COMUNICADO_ARQUIVADO',
  'COMUNICADO_EXCLUIDO',
  // Só a edição de comunicado PUBLICADO, que mexe na agenda de alunos
  // (decidido em 24/11/2026). Rascunho continua fora.
  'COMUNICADO_EDITADO',

  // Relatórios (§5.9.1). É leitura, e não escrita, mas tira do sistema a
  // lista nominal com as justificativas: fica registrado quem levou os dados.
  'PARTICIPANTES_EXPORTADOS',

  // Dispensas (§6.4)
  'DISPENSA_REGISTRADA',
  'DISPENSA_CANCELADA',

  // Conflitos (§6.2 e §5.7)
  'CONFLITO_REGISTRADO',
  'CONFLITO_CONVIVENCIA_AUTORIZADA',

  // Autorizações do grêmio (§5.6)
  'AUTORIZACAO_SOLICITADA',
  'AUTORIZACAO_CANCELADA',
  'AUTORIZACAO_APROVADA',
  'AUTORIZACAO_RECUSADA',
] as const;

export type AcaoDeAuditoria = (typeof ACOES_DE_AUDITORIA)[number];

/** O que `LogAuditoria.entidade` pode valer. */
export const ENTIDADES_AUDITADAS = [
  'Usuario',
  'ImportacaoDeUsuarios',
  'Comunicado',
  'ItemAgenda',
  'Conflito',
  'SolicitacaoAutorizacao',
] as const;

export type EntidadeAuditada = (typeof ENTIDADES_AUDITADAS)[number];
