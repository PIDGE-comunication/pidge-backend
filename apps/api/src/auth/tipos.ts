import { Papel, Serie, Turno } from '@prisma/client';

import { PermissoesEfetivas } from './permissoes';

/** Conteúdo do access token. `sub` é o id do usuário, por convenção do JWT. */
export interface PayloadDoToken {
  sub: string;
  papel: Papel;
}

/**
 * Usuário resolvido pelo JwtAuthGuard e anexado à requisição.
 * Vem do banco, não do token: assim desativar uma conta tem efeito imediato,
 * em vez de esperar os 15 minutos de validade do access token.
 */
export interface UsuarioAutenticado {
  id: string;
  nome: string;
  /** Login e contato da gestão. Nulo no aluno, que entra pela matrícula. */
  email: string | null;
  /** Login do aluno. Nulo em quem não é aluno. */
  matricula: string | null;
  papel: Papel;
  precisaTrocarSenha: boolean;
}

/** Enturmação do ano corrente, presente apenas quando o usuário é ALUNO. */
export class PerfilDoAluno {
  anoLetivo!: number;
  serie!: Serie;
  turno!: Turno;
  curso!: { id: string; nome: string; sigla: string };
}

export class UsuarioDaResposta {
  id!: string;
  nome!: string;
  email!: string | null;
  matricula!: string | null;
  papel!: Papel;
  precisaTrocarSenha!: boolean;
  perfilAluno!: PerfilDoAluno | null;
}

/** Resposta de `POST /auth/login`. */
export class RespostaDeLogin {
  accessToken!: string;
  usuario!: UsuarioDaResposta;
  trocaSenhaObrigatoria?: true;
}

/** Resposta de `POST /auth/refresh`. */
export class RespostaDeRefresh {
  accessToken!: string;
}

/** Resposta de `GET /auth/eu`. */
export class RespostaDeEu {
  usuario!: UsuarioDaResposta;
  permissoes!: PermissoesEfetivas;
}
