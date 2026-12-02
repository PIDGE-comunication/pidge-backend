import type { StatusComunicado } from '@prisma/client';

import { ComunicadoAuditado, ItemDeAgendaBase } from '../usuarios/tipos';

/** O comunicado embutido no item da agenda do aluno. */
export class ComunicadoDoItemDaAgenda extends ComunicadoAuditado {
  status!: StatusComunicado;
  /**
   * O comunicado foi arquivado antes de o evento começar: o evento não vai
   * acontecer (§5.8.3). O item fica na agenda como histórico, e o `.ics` o
   * manda como `STATUS:CANCELLED`.
   */
  eventoCancelado!: boolean;
}

/**
 * Item devolvido pelas rotas do aluno (§5.8).
 *
 * É a mesma forma da visão de auditoria do Super Admin (§5.2), mais `marcadoEm`
 * — o front precisa dele para saber se o item está na agenda por escolha do
 * aluno (§5.8.1) — e o status do comunicado, para mostrar o cancelado.
 */
export class ItemDaAgenda extends ItemDeAgendaBase {
  marcadoEm!: Date | null;
  comunicado!: ComunicadoDoItemDaAgenda;
}
