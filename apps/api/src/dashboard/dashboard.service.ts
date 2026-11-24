import { Injectable } from '@nestjs/common';
import {
  Papel,
  Prisma,
  StatusComunicado,
  StatusConflito,
  StatusSolicitacao,
} from '@prisma/client';

import type {
  ComunicadoDoPainel,
  ComunicadosDoAutor,
  Dashboard,
  DashboardDaGestao,
  DashboardDoAluno,
  DashboardDoSuperAdmin,
} from './tipos';
import { AgendaService } from '../agenda/agenda.service';
import type { UsuarioAutenticado } from '../auth/tipos';
import { AutorizacoesService } from '../autorizacoes/autorizacoes.service';
import { ListarAutorizacoesDto } from '../autorizacoes/dto/autorizacao.dto';
import { ComunicadosService } from '../comunicados/comunicados.service';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';
import { ConflitoService } from '../conflitos/conflito.service';
import { ListarConflitosDto } from '../conflitos/dto/conflito.dto';
import { NotificacoesService } from '../notificacoes/notificacoes.service';

/** Tamanho das "listas curtas" da §5.11. */
const TAMANHO_DA_LISTA = 5;

const COMUNICADO_DO_PAINEL = {
  id: true,
  titulo: true,
  nivel: true,
  status: true,
  inicioEvento: true,
  fimEvento: true,
  local: true,
  criadoEm: true,
} satisfies Prisma.ComunicadoSelect;

/** Um registro com todas as chaves do enum zeradas. */
function zerado<T extends string>(valores: Record<string, T>): Record<T, number> {
  const contagem = {} as Record<T, number>;

  for (const valor of Object.values(valores)) {
    contagem[valor] = 0;
  }

  return contagem;
}

/**
 * `GET /dashboard` (§5.11): contadores e listas curtas, um formato por papel.
 *
 * Não tem regra própria. Cada número e cada lista vêm do service dono do
 * assunto, com o mesmo escopo das rotas dele — o painel nunca mostra mais do
 * que o usuário veria abrindo a tela correspondente.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificacoes: NotificacoesService,
    private readonly agenda: AgendaService,
    private readonly comunicados: ComunicadosService,
    private readonly conflitos: ConflitoService,
    private readonly autorizacoes: AutorizacoesService,
    private readonly relogio: RelogioService,
  ) {}

  async montar(usuario: UsuarioAutenticado): Promise<Dashboard> {
    switch (usuario.papel) {
      case Papel.ALUNO:
        return this.doAluno(usuario);
      case Papel.SUPER_ADMIN:
        return this.doSuperAdmin(usuario);
      case Papel.ADMIN:
      case Papel.GREMIO:
        return this.daGestao(usuario, usuario.papel);
    }
  }

  private async doAluno(usuario: UsuarioAutenticado): Promise<DashboardDoAluno> {
    const [{ naoLidas }, proximos, naoLidos] = await Promise.all([
      this.notificacoes.contarNaoLidas(usuario.id),
      this.agenda.proximos(usuario),
      this.comunicados.naoLidos(usuario, TAMANHO_DA_LISTA),
    ]);

    return {
      papel: Papel.ALUNO,
      notificacoesNaoLidas: naoLidas,
      comunicadosNaoLidos: naoLidos.total,
      proximos,
      naoLidos: naoLidos.dados,
    };
  }

  private async daGestao(
    usuario: UsuarioAutenticado,
    papel: typeof Papel.ADMIN | typeof Papel.GREMIO,
  ): Promise<DashboardDaGestao> {
    const [{ naoLidas }, { pendentes }, doAutor] = await Promise.all([
      this.notificacoes.contarNaoLidas(usuario.id),
      this.conflitos.contarPendentes(usuario),
      this.comunicadosDoAutor(usuario.id),
    ]);

    return {
      papel,
      notificacoesNaoLidas: naoLidas,
      conflitosPendentes: pendentes,
      ...doAutor,
    };
  }

  /** Contagem por status, últimos e próximos eventos do próprio usuário. */
  private async comunicadosDoAutor(autorId: string): Promise<ComunicadosDoAutor> {
    const meus = { autorId, deletadoEm: null };

    const [porStatus, ultimos, proximosEventos] = await Promise.all([
      this.prisma.comunicado.groupBy({
        by: ['status'],
        where: meus,
        _count: { _all: true },
      }),
      this.prisma.comunicado.findMany({
        where: meus,
        select: COMUNICADO_DO_PAINEL,
        orderBy: { criadoEm: 'desc' },
        take: TAMANHO_DA_LISTA,
      }),
      this.prisma.comunicado.findMany({
        where: {
          ...meus,
          status: StatusComunicado.PUBLICADO,
          inicioEvento: { not: null },
          fimEvento: { gte: this.relogio.agora() },
        },
        select: COMUNICADO_DO_PAINEL,
        orderBy: { inicioEvento: 'asc' },
        take: TAMANHO_DA_LISTA,
      }),
    ]);

    const meusComunicados = zerado(StatusComunicado);
    for (const linha of porStatus) {
      meusComunicados[linha.status] = linha._count._all;
    }

    return {
      meusComunicados,
      ultimosComunicados: ultimos satisfies ComunicadoDoPainel[],
      proximosEventos: proximosEventos satisfies ComunicadoDoPainel[],
    };
  }

  private async doSuperAdmin(
    usuario: UsuarioAutenticado,
  ): Promise<DashboardDoSuperAdmin> {
    const filaPendente = Object.assign(new ListarAutorizacoesDto(), {
      status: StatusSolicitacao.PENDENTE,
      limite: TAMANHO_DA_LISTA,
    });
    const conflitosPendentes = Object.assign(new ListarConflitosDto(), {
      status: StatusConflito.PENDENTE,
      limite: TAMANHO_DA_LISTA,
    });

    const [{ naoLidas }, fila, conflitos, entregasPendentes, porPapel, doAutor] =
      await Promise.all([
        this.notificacoes.contarNaoLidas(usuario.id),
        this.autorizacoes.listar(filaPendente),
        this.conflitos.listar(conflitosPendentes, usuario),
        this.prisma.entregaPendente.count({
          where: { entregueEm: null, usuario: { deletadoEm: null } },
        }),
        this.prisma.usuario.groupBy({
          by: ['papel'],
          where: { ativo: true, deletadoEm: null },
          _count: { _all: true },
        }),
        this.comunicadosDoAutor(usuario.id),
      ]);

    const usuarios = zerado(Papel);
    for (const linha of porPapel) {
      usuarios[linha.papel] = linha._count._all;
    }

    return {
      papel: Papel.SUPER_ADMIN,
      notificacoesNaoLidas: naoLidas,
      // Os totais vêm das próprias listagens: mesmo filtro, mesma contagem.
      conflitosPendentes: conflitos.meta.total,
      autorizacoesPendentes: fila.meta.total,
      entregasPendentes,
      usuarios,
      filaDeAutorizacoes: fila.dados,
      conflitosRecentes: conflitos.dados,
      ...doAutor,
    };
  }
}
