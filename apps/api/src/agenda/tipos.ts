import type { ItemDeAgendaAuditado } from '../usuarios/tipos';

/**
 * Item devolvido pelas rotas do aluno (§5.8).
 *
 * É a mesma forma da visão de auditoria do Super Admin (§5.2), mais `marcadoEm`
 * — o front precisa dele para saber se o item está na agenda por escolha do
 * aluno (§5.8.1).
 */
export interface ItemDaAgenda extends ItemDeAgendaAuditado {
  marcadoEm: Date | null;
}
