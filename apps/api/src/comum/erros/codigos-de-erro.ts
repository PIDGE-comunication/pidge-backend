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

/** Código usado quando a exceção não é de domínio nem HTTP conhecida. */
export const CODIGO_ERRO_INTERNO = 'ERRO_INTERNO';
