import {
  NivelObrig,
  Papel,
  Serie,
  StatusItemAgenda,
  TipoDeCredencial,
  Turno,
} from '@prisma/client';

export interface CursoResumido {
  id: string;
  nome: string;
  sigla: string;
}

/** Matrícula do aluno em um ano letivo. */
export interface MatriculaDoAluno {
  id: string;
  matricula: string;
  anoLetivo: number;
  serie: Serie;
  turno: Turno;
  curso: CursoResumido;
}

interface UsuarioBase {
  id: string;
  nome: string;
  email: string;
  papel: Papel;
  ativo: boolean;
  precisaTrocarSenha: boolean;
  ultimoLoginEm: Date | null;
  criadoEm: Date;
  atualizadoEm: Date;
}

/** Item de `GET /usuarios`: só a matrícula mais recente. */
export interface UsuarioResumido extends UsuarioBase {
  perfilAluno: MatriculaDoAluno | null;
}

/** `GET /usuarios/:id`: histórico completo, da matrícula mais nova para a mais velha. */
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
    email: string;
    papel: Papel;
  };
}

/** Item de `GET /usuarios/:id/agenda`, a visão de auditoria do Super Admin. */
export interface ItemDeAgendaAuditado {
  id: string;
  status: StatusItemAgenda;
  automatico: boolean;
  justificativa: string | null;
  dispensadoEm: Date | null;
  lidoEm: Date | null;
  criadoEm: Date;
  comunicado: {
    id: string;
    titulo: string;
    nivel: NivelObrig;
    inicioEvento: Date | null;
    fimEvento: Date | null;
    local: string | null;
  };
}
