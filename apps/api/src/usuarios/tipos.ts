import { Papel, Serie, TipoDeCredencial, Turno } from '@prisma/client';

import type { ItemDeAgenda } from '../agenda/tipos';

export interface CursoResumido {
  id: string;
  nome: string;
  sigla: string;
}

/** Enturmação do aluno em um ano letivo. A matrícula fica na conta. */
export interface MatriculaDoAluno {
  id: string;
  anoLetivo: number;
  serie: Serie;
  turno: Turno;
  curso: CursoResumido;
}

interface UsuarioBase {
  id: string;
  nome: string;
  /** Login da gestão. Nulo no aluno, que entra pela matrícula. */
  email: string | null;
  /** Login do aluno, único na escola. Nulo em quem não é aluno. */
  matricula: string | null;
  papel: Papel;
  ativo: boolean;
  precisaTrocarSenha: boolean;
  ultimoLoginEm: Date | null;
  criadoEm: Date;
  atualizadoEm: Date;
}

/** Item de `GET /usuarios`: só a enturmação mais recente. */
export interface UsuarioResumido extends UsuarioBase {
  perfilAluno: MatriculaDoAluno | null;
}

/** `GET /usuarios/:id`: histórico completo, do ano mais novo para o mais velho. */
export interface UsuarioDetalhado extends UsuarioBase {
  perfisAluno: MatriculaDoAluno[];
}

/**
 * Item da fila de credenciais a entregar em mãos.
 * Nunca carrega a senha: só quem precisa receber e desde quando.
 */
export interface EntregaPendenteDaFila {
  id: string;
  tipo: TipoDeCredencial;
  criadoEm: Date;
  usuario: {
    id: string;
    nome: string;
    email: string | null;
    matricula: string | null;
    papel: Papel;
  };
}

/**
 * Item de `GET /usuarios/:id/agenda`, a visão de auditoria do Super Admin.
 *
 * É o mesmo formato da agenda do aluno (§5.8). A diferença está no recorte: a
 * auditoria traz também os registros de leitura, que não estão na agenda
 * (§5.8.1) — `automatico` e `marcadoEm` dizem qual é qual.
 */
export type ItemDeAgendaAuditado = ItemDeAgenda;
