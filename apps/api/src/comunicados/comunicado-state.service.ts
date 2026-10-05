import { Injectable } from '@nestjs/common';
import { StatusComunicado } from '@prisma/client';

import { TransicaoInvalida } from '../comum/erros/erros-de-dominio';

/**
 * Tabela de transições permitidas, transcrita do diagrama da seção 6.1.
 * Qualquer transição fora daqui é `409 TRANSICAO_INVALIDA`.
 */
const TRANSICOES: Record<StatusComunicado, StatusComunicado[]> = {
  [StatusComunicado.RASCUNHO]: [
    StatusComunicado.AGUARDANDO_AUTORIZACAO, // GR solicita
    StatusComunicado.PUBLICADO, // AD publica direto
  ],
  [StatusComunicado.AGUARDANDO_AUTORIZACAO]: [
    StatusComunicado.AUTORIZADO, // SA aprova
    StatusComunicado.REJEITADO, // SA recusa
    StatusComunicado.RASCUNHO, // GR cancela a própria solicitação
  ],
  [StatusComunicado.AUTORIZADO]: [
    StatusComunicado.PUBLICADO, // GR publica
    StatusComunicado.RASCUNHO, // qualquer PATCH invalida a autorização
  ],
  [StatusComunicado.REJEITADO]: [
    StatusComunicado.RASCUNHO, // GR edita para reenviar
  ],
  [StatusComunicado.PUBLICADO]: [
    StatusComunicado.RASCUNHO, // despublicar
    StatusComunicado.ARQUIVADO, // arquivar ou fim da exibição
  ],
  [StatusComunicado.ARQUIVADO]: [], // terminal
};

/**
 * Estados em que o conteúdo pode ser editado.
 *
 * `RASCUNHO`, `REJEITADO` e `PUBLICADO` vêm da §5.4. `AUTORIZADO` entra porque a
 * §5.6 manda aceitar o PATCH e devolver o comunicado para `RASCUNHO` — é o que
 * impede o grêmio de ter um texto aprovado e publicar outro.
 */
const EDITAVEIS: StatusComunicado[] = [
  StatusComunicado.RASCUNHO,
  StatusComunicado.REJEITADO,
  StatusComunicado.PUBLICADO,
  StatusComunicado.AUTORIZADO,
];

@Injectable()
export class ComunicadoStateService {
  podeTransitar(de: StatusComunicado, para: StatusComunicado): boolean {
    return TRANSICOES[de].includes(para);
  }

  /** Lança `TRANSICAO_INVALIDA` quando o mapa não permite. */
  garantirTransicao(de: StatusComunicado, para: StatusComunicado): void {
    if (!this.podeTransitar(de, para)) {
      throw new TransicaoInvalida(
        `Não é possível ir de ${de} para ${para}.`,
        { de, para, permitidas: TRANSICOES[de] },
      );
    }
  }

  podeEditar(status: StatusComunicado): boolean {
    return EDITAVEIS.includes(status);
  }

  garantirEditavel(status: StatusComunicado): void {
    if (!this.podeEditar(status)) {
      throw new TransicaoInvalida(
        `Um comunicado em ${status} não pode ser editado.`,
        { status, editaveis: EDITAVEIS },
      );
    }
  }

  /**
   * Os dois estados que a edição devolve para `RASCUNHO` (§6.1):
   *
   * - `AUTORIZADO`: editar invalida a autorização (§5.6), para o grêmio não
   *   aprovar um texto e publicar outro.
   * - `REJEITADO`: é a seta "(GR: editar) → RASCUNHO" do diagrama, e o único
   *   caminho de volta — sem ela, um comunicado recusado nunca poderia ser
   *   reenviado, porque só se solicita autorização a partir de `RASCUNHO`.
   *
   * Nos outros estados editáveis o status não muda.
   */
  statusDepoisDeEditar(status: StatusComunicado): StatusComunicado {
    return status === StatusComunicado.AUTORIZADO ||
      status === StatusComunicado.REJEITADO
      ? StatusComunicado.RASCUNHO
      : status;
  }

  transicoesDe(status: StatusComunicado): StatusComunicado[] {
    return [...TRANSICOES[status]];
  }
}
