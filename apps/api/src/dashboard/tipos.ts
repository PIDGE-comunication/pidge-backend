import { ApiProperty } from '@nestjs/swagger';
import { NivelObrig, Papel, StatusComunicado } from '@prisma/client';

import { ItemDaAgenda } from '../agenda/tipos';
import { SolicitacaoDaResposta } from '../autorizacoes/tipos';
import { ComunicadoResumido } from '../comunicados/tipos';
import { ConflitoDaResposta } from '../conflitos/tipos';

/** Comunicado nas listas curtas do painel da gestão. */
export class ComunicadoDoPainel {
  id!: string;
  titulo!: string;
  nivel!: NivelObrig;
  status!: StatusComunicado;
  inicioEvento!: Date | null;
  fimEvento!: Date | null;
  local!: string | null;
  criadoEm!: Date;
}

/** A tela `inicio` do aluno (§8): próximos itens e não lidos. */
export class DashboardDoAluno {
  @ApiProperty({ enum: [Papel.ALUNO] })
  papel!: typeof Papel.ALUNO;
  notificacoesNaoLidas!: number;
  /** Total de comunicados do mural que o aluno ainda não abriu. */
  comunicadosNaoLidos!: number;
  /** Os mesmos itens de `GET /agenda/proximos`. */
  proximos!: ItemDaAgenda[];
  /** Os mais recentes entre os não lidos. */
  naoLidos!: ComunicadoResumido[];
}

/**
 * Os comunicados do próprio usuário. Da gestão desde a tarefa 9; do Super
 * Admin desde 24/11/2026, porque a matriz da §7 o deixa criar e publicar.
 */
export class ComunicadosDoAutor {
  /** Quantos comunicados o usuário tem em cada status. Sempre os seis. */
  meusComunicados!: Record<StatusComunicado, number>;
  ultimosComunicados!: ComunicadoDoPainel[];
  /** Publicados pelo usuário cujo evento ainda não terminou. */
  proximosEventos!: ComunicadoDoPainel[];
}

/** O `painel` de Admin e Grêmio (§8). */
export class DashboardDaGestao extends ComunicadosDoAutor {
  @ApiProperty({ enum: [Papel.ADMIN, Papel.GREMIO] })
  papel!: typeof Papel.ADMIN | typeof Papel.GREMIO;
  notificacoesNaoLidas!: number;
  conflitosPendentes!: number;
}

/** O `painel` do Super Admin (§8). */
export class DashboardDoSuperAdmin extends ComunicadosDoAutor {
  @ApiProperty({ enum: [Papel.SUPER_ADMIN] })
  papel!: typeof Papel.SUPER_ADMIN;
  notificacoesNaoLidas!: number;
  conflitosPendentes!: number;
  autorizacoesPendentes!: number;
  /** Credenciais na fila para entregar em mãos (§10, item 3). */
  entregasPendentes!: number;
  /** Contas ativas por papel. Sempre os quatro. */
  usuarios!: Record<Papel, number>;
  /** As pendentes há mais tempo. */
  filaDeAutorizacoes!: SolicitacaoDaResposta[];
  /** Os pendentes detectados mais recentemente. */
  conflitosRecentes!: ConflitoDaResposta[];
}

/**
 * Resposta de `GET /dashboard` (§5.11): uma rota, um formato por papel. O
 * campo `papel` diz qual dos três veio.
 */
export type Dashboard =
  | DashboardDoAluno
  | DashboardDaGestao
  | DashboardDoSuperAdmin;
