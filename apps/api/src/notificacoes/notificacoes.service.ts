import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { ListarNotificacoesDto } from './dto/listar-notificacoes.dto';
import type {
  ContagemDeNotificacoes,
  ConteudoDaNotificacao,
  EntidadeDaNotificacao,
  NotificacaoDaResposta,
} from './tipos';
import type { UsuarioAutenticado } from '../auth/tipos';
import { NotificacaoNaoEncontrada } from '../comum/erros/erros-de-dominio';
import { paginar, RespostaPaginada } from '../comum/paginacao/resposta-paginada';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';

const SELECAO_DE_NOTIFICACAO = {
  id: true,
  tipo: true,
  titulo: true,
  mensagem: true,
  linkRelativo: true,
  entidade: true,
  entidadeId: true,
  lidaEm: true,
  criadoEm: true,
} satisfies Prisma.NotificacaoSelect;

/**
 * Notificações dentro do sistema (§5.10).
 *
 * Não há envio para fora — nem e-mail, nem push (§10, item 3). O front
 * descobre o que há de novo consultando `/notificacoes/contagem` a cada 60s
 * (§10, item 4).
 *
 * `notificar` recebe o `tx` de quem chama: a notificação nasce na mesma
 * transação do fato que a causou, e some junto se ele for desfeito.
 */
@Injectable()
export class NotificacoesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly relogio: RelogioService,
  ) {}

  /**
   * Cria uma notificação para cada destinatário. Id repetido conta uma vez —
   * "os dois autores" pode ser a mesma pessoa.
   */
  async notificar(
    destinatarios: string[],
    conteudo: ConteudoDaNotificacao,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<number> {
    const unicos = [...new Set(destinatarios)];

    if (unicos.length === 0) {
      return 0;
    }

    const criadoEm = this.relogio.agora();

    const { count } = await tx.notificacao.createMany({
      data: unicos.map((usuarioId) => ({ usuarioId, ...conteudo, criadoEm })),
    });

    return count;
  }

  /** `GET /notificacoes` — as do próprio usuário, da mais nova para a mais antiga. */
  async listar(
    filtros: ListarNotificacoesDto,
    usuario: UsuarioAutenticado,
  ): Promise<RespostaPaginada<NotificacaoDaResposta>> {
    const where: Prisma.NotificacaoWhereInput = {
      usuarioId: usuario.id,
      ...(filtros.apenasNaoLidas ? { lidaEm: null } : {}),
    };

    const [dados, total] = await this.prisma.$transaction([
      this.prisma.notificacao.findMany({
        where,
        select: SELECAO_DE_NOTIFICACAO,
        orderBy: [{ criadoEm: filtros.ordem }, { id: 'asc' }],
        skip: filtros.pular,
        take: filtros.limite,
      }),
      this.prisma.notificacao.count({ where }),
    ]);

    return paginar(dados, total, filtros.page, filtros.limite);
  }

  /** `GET /notificacoes/contagem` — o que o polling do front consulta. */
  async contarNaoLidas(usuarioId: string): Promise<ContagemDeNotificacoes> {
    const naoLidas = await this.prisma.notificacao.count({
      where: { usuarioId, lidaEm: null },
    });

    return { naoLidas };
  }

  /**
   * `PATCH /notificacoes/:id/lida`. Notificação de outra pessoa responde o
   * mesmo 404 de uma que não existe: não se confirma a ninguém que ela existe.
   * Marcar de novo mantém a data da primeira leitura.
   */
  async marcarLida(
    id: string,
    usuario: UsuarioAutenticado,
  ): Promise<NotificacaoDaResposta> {
    const notificacao = await this.prisma.notificacao.findFirst({
      where: { id, usuarioId: usuario.id },
      select: SELECAO_DE_NOTIFICACAO,
    });

    if (notificacao === null) {
      throw new NotificacaoNaoEncontrada();
    }

    if (notificacao.lidaEm !== null) {
      return notificacao;
    }

    return this.prisma.notificacao.update({
      where: { id },
      data: { lidaEm: this.relogio.agora() },
      select: SELECAO_DE_NOTIFICACAO,
    });
  }

  /** `POST /notificacoes/marcar-todas-lidas`. */
  async marcarTodasLidas(usuario: UsuarioAutenticado): Promise<{ marcadas: number }> {
    const { count } = await this.prisma.notificacao.updateMany({
      where: { usuarioId: usuario.id, lidaEm: null },
      data: { lidaEm: this.relogio.agora() },
    });

    return { marcadas: count };
  }

  /**
   * Marca como lidas as notificações do usuário sobre uma entidade.
   *
   * É o que `POST /conflitos/:id/ciente` (§5.7) e `POST /comunicados/:id/leitura`
   * (§5.8) usam: quem abriu o conflito ou o comunicado já viu o aviso dele.
   */
  async marcarLidasDaEntidade(
    usuarioId: string,
    entidade: EntidadeDaNotificacao,
    entidadeId: string,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<number> {
    const { count } = await tx.notificacao.updateMany({
      where: { usuarioId, entidade, entidadeId, lidaEm: null },
      data: { lidaEm: this.relogio.agora() },
    });

    return count;
  }
}
