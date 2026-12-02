import { HttpStatus } from '@nestjs/common';

/**
 * Tabela 4.1 da especificação, transcrita.
 *
 * Serve de fonte única para as exceções concretas e para o teste que garante
 * que nenhum código da tabela ficou sem classe.
 *
 * Os doze últimos nasceram como proposta durante as tarefas 3 e 4 — a tabela
 * original não cobria nada do CRUD das §5.2 e §5.3, nem "id não existe" — e
 * foram aprovados e incorporados à §4.1 em 17/08/2026. A ordem preserva essa
 * história: primeiro os códigos originais, depois os incorporados.
 */
export const CODIGOS_DE_ERRO = {
  CREDENCIAIS_INVALIDAS: HttpStatus.UNAUTHORIZED,
  CONTA_DESATIVADA: HttpStatus.FORBIDDEN,
  TROCA_DE_SENHA_OBRIGATORIA: HttpStatus.FORBIDDEN,
  SEM_PERMISSAO: HttpStatus.FORBIDDEN,
  NAO_E_AUTOR: HttpStatus.FORBIDDEN,
  AGUARDANDO_AUTORIZACAO: HttpStatus.FORBIDDEN,
  TRANSICAO_INVALIDA: HttpStatus.CONFLICT,
  CONFLITO_DE_AGENDA: HttpStatus.CONFLICT,
  JUSTIFICATIVA_OBRIGATORIA: HttpStatus.UNPROCESSABLE_ENTITY,
  DISPENSA_NAO_PERMITIDA: HttpStatus.UNPROCESSABLE_ENTITY,
  SEGMENTO_VAZIO: HttpStatus.UNPROCESSABLE_ENTITY,
  JANELA_INVALIDA: HttpStatus.UNPROCESSABLE_ENTITY,

  USUARIO_NAO_ENCONTRADO: HttpStatus.NOT_FOUND,
  CURSO_NAO_ENCONTRADO: HttpStatus.NOT_FOUND,
  COMUNICADO_NAO_ENCONTRADO: HttpStatus.NOT_FOUND,
  ANO_LETIVO_NAO_ENCONTRADO: HttpStatus.NOT_FOUND,
  EMAIL_EM_USO: HttpStatus.CONFLICT,
  MATRICULA_EM_USO: HttpStatus.CONFLICT,
  CURSO_DUPLICADO: HttpStatus.CONFLICT,
  CURSO_COM_ALUNOS: HttpStatus.CONFLICT,
  ANO_LETIVO_DUPLICADO: HttpStatus.CONFLICT,
  ANO_LETIVO_NAO_CONFIGURADO: HttpStatus.CONFLICT,
  PLANILHA_INVALIDA: HttpStatus.UNPROCESSABLE_ENTITY,
  ANEXO_INVALIDO: HttpStatus.UNPROCESSABLE_ENTITY,

  // Incorporado em 05/10/2026, com as rotas da agenda (§5.8).
  NIVEL_INCOMPATIVEL: HttpStatus.UNPROCESSABLE_ENTITY,

  // Incorporado em 05/10/2026, com as rotas de conflito (§5.7).
  CONFLITO_NAO_ENCONTRADO: HttpStatus.NOT_FOUND,

  // Incorporado em 05/10/2026, com as rotas de autorização (§5.6).
  AUTORIZACAO_NAO_ENCONTRADA: HttpStatus.NOT_FOUND,

  // Incorporado em 05/10/2026, com as rotas de notificação (§5.10).
  NOTIFICACAO_NAO_ENCONTRADA: HttpStatus.NOT_FOUND,

  // Incorporado em 24/11/2026, com os relatórios de engajamento (§5.9).
  RELATORIO_INDISPONIVEL: HttpStatus.CONFLICT,

  // Incorporados em 24/11/2026, com as regras pendentes (tarefa 11).
  OPERACAO_NA_PROPRIA_CONTA: HttpStatus.UNPROCESSABLE_ENTITY,
  CURSO_INATIVO: HttpStatus.UNPROCESSABLE_ENTITY,
  CREDENCIAL_INCOMPATIVEL: HttpStatus.UNPROCESSABLE_ENTITY,

  // Incorporado em 24/11/2026, com a preparação para produção (tarefa 12).
  MUITAS_TENTATIVAS: HttpStatus.TOO_MANY_REQUESTS,
} as const satisfies Record<string, HttpStatus>;

export type CodigoDeErro = keyof typeof CODIGOS_DE_ERRO;

/** Código usado quando a exceção não é de domínio nem HTTP conhecida. */
export const CODIGO_ERRO_INTERNO = 'ERRO_INTERNO';
