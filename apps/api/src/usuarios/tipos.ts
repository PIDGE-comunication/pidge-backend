import {
  NivelObrig,
  Papel,
  Serie,
  StatusItemAgenda,
  TipoDeCredencial,
  Turno,
} from '@prisma/client';

export class CursoResumido {
  id!: string;
  nome!: string;
  sigla!: string;
}

/** Enturmação do aluno em um ano letivo. A matrícula fica na conta. */
export class MatriculaDoAluno {
  id!: string;
  anoLetivo!: number;
  serie!: Serie;
  turno!: Turno;
  curso!: CursoResumido;
}

class UsuarioBase {
  id!: string;
  nome!: string;
  /** Login da gestão. Nulo no aluno, que entra pela matrícula. */
  email!: string | null;
  /** Login do aluno, único na escola. Nulo em quem não é aluno. */
  matricula!: string | null;
  papel!: Papel;
  ativo!: boolean;
  precisaTrocarSenha!: boolean;
  ultimoLoginEm!: Date | null;
  criadoEm!: Date;
  atualizadoEm!: Date;
}

/** Item de `GET /usuarios`: só a enturmação mais recente. */
export class UsuarioResumido extends UsuarioBase {
  perfilAluno!: MatriculaDoAluno | null;
}

/** `GET /usuarios/:id`: histórico completo, do ano mais novo para o mais velho. */
export class UsuarioDetalhado extends UsuarioBase {
  perfisAluno!: MatriculaDoAluno[];
}

/**
 * Item da fila de credenciais a entregar em mãos.
 * Nunca carrega a senha: só quem precisa receber e desde quando.
 */
export class EntregaPendenteDaFila {
  id!: string;
  tipo!: TipoDeCredencial;
  criadoEm!: Date;
  usuario!: {
    id: string;
    nome: string;
    email: string | null;
    matricula: string | null;
    papel: Papel;
  };
}

export class ComunicadoAuditado {
  id!: string;
  titulo!: string;
  nivel!: NivelObrig;
  inicioEvento!: Date | null;
  fimEvento!: Date | null;
  local!: string | null;
}

/** O que a agenda do aluno e a visão de auditoria têm em comum. */
export class ItemDeAgendaBase {
  id!: string;
  status!: StatusItemAgenda;
  automatico!: boolean;
  justificativa!: string | null;
  dispensadoEm!: Date | null;
  lidoEm!: Date | null;
  criadoEm!: Date;
}

/** Item de `GET /usuarios/:id/agenda`, a visão de auditoria do Super Admin. */
export class ItemDeAgendaAuditado extends ItemDeAgendaBase {
  comunicado!: ComunicadoAuditado;
}

export class ErroDeLinha {
  linha!: number;
  motivo!: string;
}

/**
 * Resposta de `POST /usuarios/importar`.
 *
 * A §5.2 prevê `{ criados, ignorados, erros }`. `matriculados` foi acrescentado
 * porque o histórico de matrícula precisa de uma forma de avançar de ano: sem
 * ele, reimportar a escola em 2027 marcaria todos como ignorados e não criaria
 * matrícula nenhuma. Ver docs/pendencias-tecnicas.md, item 4b.
 */
export class ResultadoDaImportacao {
  /** Contas novas. */
  criados!: number;
  /** Contas que já existiam e ganharam matrícula no ano informado. */
  matriculados!: number;
  /** Nada a fazer: a conta existe e já tem matrícula naquele ano. */
  ignorados!: number;
  erros!: ErroDeLinha[];
}

/** Respostas que devolvem algo além da conta. */
export class UsuarioCriado {
  usuario!: UsuarioDetalhado;
  /** Exibida uma vez só: o banco guarda apenas o hash. */
  senhaProvisoria!: string;
}

export class CredenciaisAlteradas {
  usuario!: UsuarioDetalhado;
  sessoesEncerradas!: number;
}

export class SenhaResetada {
  senhaProvisoria!: string;
}
