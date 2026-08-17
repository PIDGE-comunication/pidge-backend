import { HttpStatus } from '@nestjs/common';

/**
 * Tabela 4.1 da especificação, transcrita.
 * Serve de fonte única para as exceções concretas e para o teste que garante
 * que nenhum código da tabela ficou sem classe.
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
} as const satisfies Record<string, HttpStatus>;

export type CodigoDeErro = keyof typeof CODIGOS_DE_ERRO;

/**
 * Códigos que a tabela 4.1 não prevê, mas que as rotas das seções 5.2 e 5.3
 * exigem — não há como responder "curso com alunos vinculados → 409" (§5.3) ou
 * "e-mail já cadastrado" sem um código.
 *
 * São uma PROPOSTA de extensão à tabela 4.1, pendente de aprovação. Ficam
 * separados de propósito, para a tabela original continuar auditável.
 * Ver docs/pendencias-tecnicas.md, item 7.
 */
export const CODIGOS_ADICIONAIS = {
  USUARIO_NAO_ENCONTRADO: HttpStatus.NOT_FOUND,
  CURSO_NAO_ENCONTRADO: HttpStatus.NOT_FOUND,
  EMAIL_EM_USO: HttpStatus.CONFLICT,
  MATRICULA_EM_USO: HttpStatus.CONFLICT,
  CURSO_DUPLICADO: HttpStatus.CONFLICT,
  CURSO_COM_ALUNOS: HttpStatus.CONFLICT,
  PLANILHA_INVALIDA: HttpStatus.UNPROCESSABLE_ENTITY,
  ANO_LETIVO_NAO_ENCONTRADO: HttpStatus.NOT_FOUND,
  ANO_LETIVO_DUPLICADO: HttpStatus.CONFLICT,
  ANO_LETIVO_NAO_CONFIGURADO: HttpStatus.CONFLICT,
  COMUNICADO_NAO_ENCONTRADO: HttpStatus.NOT_FOUND,
  ANEXO_INVALIDO: HttpStatus.UNPROCESSABLE_ENTITY,
} as const satisfies Record<string, HttpStatus>;

export type CodigoAdicional = keyof typeof CODIGOS_ADICIONAIS;

/** Código usado quando a exceção não é de domínio nem HTTP conhecida. */
export const CODIGO_ERRO_INTERNO = 'ERRO_INTERNO';
