import { HttpException, HttpStatus } from '@nestjs/common';

/** Payload livre anexado a um erro. Serializado no campo `detalhes` da resposta. */
export type DetalhesDoErro = Record<string, unknown>;

/**
 * Base de toda exceção de domínio do Pidge.
 *
 * Carrega o `codigo` da tabela 4.1 da especificação, que é o contrato real com o
 * frontend — o `statusCode` sozinho não distingue, por exemplo, SEM_PERMISSAO de
 * CONTA_DESATIVADA, ambos 403.
 */
export abstract class ErroDeDominio extends HttpException {
  readonly codigo: string;
  readonly detalhes: DetalhesDoErro | null;

  protected constructor(
    codigo: string,
    mensagem: string,
    status: HttpStatus,
    detalhes?: DetalhesDoErro,
  ) {
    super(mensagem, status);
    this.codigo = codigo;
    this.detalhes = detalhes ?? null;
  }
}
