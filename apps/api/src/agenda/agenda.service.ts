import { Injectable } from '@nestjs/common';
import { NivelObrig, Prisma, StatusItemAgenda } from '@prisma/client';

import { DispensaDto } from './dto/dispensa.dto';
import { ListarAgendaDto } from './dto/listar-agenda.dto';
import { EventoDoCalendario, montarCalendario } from './icalendar';
import type { ItemDaAgenda } from './tipos';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioAutenticado } from '../auth/tipos';
import { ComunicadoPolicyService } from '../comunicados/comunicado-policy.service';
import {
  ComunicadoNaoEncontrado,
  DispensaNaoPermitida,
  JustificativaObrigatoria,
  NivelIncompativel,
} from '../comum/erros/erros-de-dominio';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';
import { NotificacoesService } from '../notificacoes/notificacoes.service';
import { LINKS } from '../notificacoes/tipos';

const TAMANHO_MINIMO_DA_JUSTIFICATIVA = 10;
const QUANTOS_PROXIMOS = 5;

const SELECAO_DE_ITEM = {
  id: true,
  status: true,
  automatico: true,
  marcadoEm: true,
  justificativa: true,
  dispensadoEm: true,
  lidoEm: true,
  criadoEm: true,
  comunicado: {
    select: {
      id: true,
      titulo: true,
      nivel: true,
      inicioEvento: true,
      fimEvento: true,
      local: true,
    },
  },
} satisfies Prisma.ItemAgendaSelect;

/**
 * A regra da §5.8.1: o item está na agenda se, e somente se, veio do fan-out
 * ou o aluno o marcou. O resto é só registro de leitura.
 */
const ESTA_NA_AGENDA = {
  OR: [{ automatico: true }, { marcadoEm: { not: null } }],
} satisfies Prisma.ItemAgendaWhereInput;

const ORDEM_DO_EVENTO = [
  { comunicado: { inicioEvento: 'asc' } },
  { criadoEm: 'asc' },
] satisfies Prisma.ItemAgendaOrderByWithRelationInput[];

interface ComunicadoDaAgenda {
  titulo: string;
  autorId: string;
  nivel: NivelObrig;
  inicioEvento: Date | null;
}

/**
 * Agenda do aluno e dispensas (§5.8 e §6.4).
 *
 * Duas coisas que este service nunca faz: apagar `ItemAgenda` — desmarcar e
 * cancelar dispensa preservam a linha, que é onde `lidoEm` mora — e mexer em
 * item automático por outro caminho que não a dispensa. Criar e remover item
 * automático é do `FanOutService`.
 */
@Injectable()
export class AgendaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly politica: ComunicadoPolicyService,
    private readonly notificacoes: NotificacoesService,
    private readonly auditoria: AuditoriaService,
    private readonly relogio: RelogioService,
  ) {}

  /** `GET /agenda`. Sem paginação: o front pede o período que vai desenhar. */
  async listar(
    filtros: ListarAgendaDto,
    usuario: UsuarioAutenticado,
  ): Promise<ItemDaAgenda[]> {
    return this.prisma.itemAgenda.findMany({
      where: {
        alunoId: usuario.id,
        ...ESTA_NA_AGENDA,
        ...(filtros.incluirDispensados
          ? {}
          : { status: StatusItemAgenda.CONFIRMADO }),
        comunicado: {
          deletadoEm: null,
          // Sem evento não há o que pôr em calendário (§2.1).
          inicioEvento: { not: null, lte: filtros.ate },
          fimEvento: { gte: filtros.de },
        },
      },
      select: SELECAO_DE_ITEM,
      orderBy: ORDEM_DO_EVENTO,
    });
  }

  /**
   * `GET /agenda/proximos` — os 5 próximos confirmados, para o dashboard.
   *
   * "Próximo" é o evento que ainda não terminou: o que está acontecendo agora
   * continua na lista até acabar.
   */
  async proximos(usuario: UsuarioAutenticado): Promise<ItemDaAgenda[]> {
    return this.prisma.itemAgenda.findMany({
      where: {
        alunoId: usuario.id,
        ...ESTA_NA_AGENDA,
        status: StatusItemAgenda.CONFIRMADO,
        comunicado: {
          deletadoEm: null,
          inicioEvento: { not: null },
          fimEvento: { gte: this.relogio.agora() },
        },
      },
      select: SELECAO_DE_ITEM,
      orderBy: ORDEM_DO_EVENTO,
      take: QUANTOS_PROXIMOS,
    });
  }

  /** `GET /agenda/exportar.ics` — os `CONFIRMADO` com evento (§5.8.1). */
  async exportarIcs(usuario: UsuarioAutenticado): Promise<string> {
    const itens = await this.prisma.itemAgenda.findMany({
      where: {
        alunoId: usuario.id,
        ...ESTA_NA_AGENDA,
        status: StatusItemAgenda.CONFIRMADO,
        comunicado: { deletadoEm: null, inicioEvento: { not: null } },
      },
      select: SELECAO_DE_ITEM,
      orderBy: ORDEM_DO_EVENTO,
    });

    const eventos: EventoDoCalendario[] = [];

    for (const item of itens) {
      if (item.comunicado.inicioEvento === null) {
        continue;
      }

      eventos.push({
        // O id do item não muda enquanto ele existir, então reexportar atualiza
        // o evento no calendário do aluno em vez de duplicá-lo.
        uid: `${item.id}@pidge`,
        inicio: item.comunicado.inicioEvento,
        fim: item.comunicado.fimEvento,
        titulo: item.comunicado.titulo,
        local: item.comunicado.local,
      });
    }

    return montarCalendario(eventos, this.relogio.agora());
  }

  /**
   * `POST /comunicados/:id/agenda` — o aluno marca um `OPCIONAL`. Idempotente:
   * marcar de novo devolve o mesmo item, com a data da primeira marcação.
   */
  async marcar(
    comunicadoId: string,
    usuario: UsuarioAutenticado,
  ): Promise<ItemDaAgenda> {
    const comunicado = await this.carregarComunicado(comunicadoId, usuario);

    if (comunicado.nivel !== NivelObrig.OPCIONAL) {
      throw new NivelIncompativel(
        'Só comunicados opcionais podem ser marcados na agenda.',
        { nivel: comunicado.nivel },
      );
    }

    if (comunicado.inicioEvento === null) {
      // §2.1: comunicado sem evento nunca entra na agenda.
      throw new NivelIncompativel(
        'Este comunicado não tem evento para marcar na agenda.',
        { nivel: comunicado.nivel },
      );
    }

    const agora = this.relogio.agora();
    const chave = this.chave(usuario.id, comunicadoId);

    // A linha pode já existir como registro de leitura; nesse caso só ganha a
    // marcação.
    const item = await this.prisma.itemAgenda.upsert({
      where: chave,
      create: {
        alunoId: usuario.id,
        comunicadoId,
        automatico: false,
        marcadoEm: agora,
      },
      update: {},
      select: SELECAO_DE_ITEM,
    });

    if (item.marcadoEm !== null) {
      return item;
    }

    return this.prisma.itemAgenda.update({
      where: chave,
      data: { marcadoEm: agora },
      select: SELECAO_DE_ITEM,
    });
  }

  /**
   * `DELETE /comunicados/:id/agenda` — desmarca, preservando a linha.
   *
   * Em `OBRIGATORIO` responde `422 DISPENSA_NAO_PERMITIDA`, que é o sinal para
   * o front abrir o fluxo de dispensa (§6.4).
   */
  async desmarcar(
    comunicadoId: string,
    usuario: UsuarioAutenticado,
  ): Promise<void> {
    const comunicado = await this.carregarComunicado(comunicadoId, usuario);

    if (comunicado.nivel === NivelObrig.OBRIGATORIO) {
      throw new DispensaNaoPermitida();
    }

    await this.prisma.itemAgenda.updateMany({
      where: { alunoId: usuario.id, comunicadoId, marcadoEm: { not: null } },
      data: { marcadoEm: null },
    });
  }

  /**
   * `POST /comunicados/:id/dispensa` — o item fica, com status `DISPENSADO`.
   *
   * Dispensar o que já está dispensado troca a justificativa e mantém a data
   * da primeira dispensa (decidido em 05/10/2026).
   *
   * O autor do comunicado é notificado a cada envio — inclusive na troca de
   * justificativa (decidido em 05/10/2026) — e a dispensa vai para o
   * `LogAuditoria`, tudo na mesma transação (§6.4).
   */
  async dispensar(
    comunicadoId: string,
    dto: DispensaDto,
    usuario: UsuarioAutenticado,
  ): Promise<ItemDaAgenda> {
    const comunicado = await this.carregarComunicado(comunicadoId, usuario);

    if (comunicado.nivel !== NivelObrig.OBRIGATORIO) {
      throw new NivelIncompativel(
        'Só comunicados obrigatórios precisam de dispensa.',
        { nivel: comunicado.nivel },
      );
    }

    const justificativa = (dto.justificativa ?? '').trim();

    if (justificativa.length < TAMANHO_MINIMO_DA_JUSTIFICATIVA) {
      throw new JustificativaObrigatoria();
    }

    const chave = this.chave(usuario.id, comunicadoId);

    const atual = await this.prisma.itemAgenda.findUnique({
      where: chave,
      select: { status: true, dispensadoEm: true },
    });

    const dispensadoEm =
      atual?.status === StatusItemAgenda.DISPENSADO &&
      atual.dispensadoEm !== null
        ? atual.dispensadoEm
        : this.relogio.agora();

    const dispensa = {
      status: StatusItemAgenda.DISPENSADO,
      justificativa,
      dispensadoEm,
    };

    // O `create` cobre o aluno que está no público e ficou sem o item do
    // fan-out — conta reativada depois da publicação, por exemplo. Ele já
    // passou por `garantirPodeVer`, então pela §2.4 o item devia existir.
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.itemAgenda.upsert({
        where: chave,
        create: {
          alunoId: usuario.id,
          comunicadoId,
          automatico: true,
          ...dispensa,
        },
        update: dispensa,
        select: SELECAO_DE_ITEM,
      });

      await this.notificacoes.notificar(
        [comunicado.autorId],
        {
          tipo: 'DISPENSA_REGISTRADA',
          titulo: 'Dispensa registrada',
          mensagem: `${usuario.nome} justificou a ausência em "${comunicado.titulo}".`,
          linkRelativo: LINKS.participantes(comunicadoId),
        },
        tx,
      );

      // A justificativa não vai para o log: só o autor e o Super Admin a
      // leem (§10, item 6), e ela já está no item.
      await this.auditoria.registrar(
        {
          acao: 'DISPENSA_REGISTRADA',
          entidade: 'ItemAgenda',
          entidadeId: item.id,
          atorId: usuario.id,
          antes: { status: atual?.status ?? null },
          depois: { status: StatusItemAgenda.DISPENSADO, comunicadoId },
        },
        tx,
      );

      return item;
    });
  }

  /** `DELETE /comunicados/:id/dispensa` — volta a `CONFIRMADO`. Idempotente. */
  async cancelarDispensa(
    comunicadoId: string,
    usuario: UsuarioAutenticado,
  ): Promise<void> {
    await this.carregarComunicado(comunicadoId, usuario);

    const dispensado = await this.prisma.itemAgenda.findFirst({
      where: {
        alunoId: usuario.id,
        comunicadoId,
        status: StatusItemAgenda.DISPENSADO,
      },
      select: { id: true },
    });

    // Sem dispensa não há o que cancelar nem o que registrar.
    if (dispensado === null) {
      return;
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.itemAgenda.update({
        where: { id: dispensado.id },
        data: {
          status: StatusItemAgenda.CONFIRMADO,
          justificativa: null,
          dispensadoEm: null,
        },
      });

      await this.auditoria.registrar(
        {
          acao: 'DISPENSA_CANCELADA',
          entidade: 'ItemAgenda',
          entidadeId: dispensado.id,
          atorId: usuario.id,
          antes: { status: StatusItemAgenda.DISPENSADO },
          depois: { status: StatusItemAgenda.CONFIRMADO, comunicadoId },
        },
        tx,
      );
    });
  }

  /**
   * `POST /comunicados/:id/leitura` — grava `lidoEm`, criando a linha se o
   * comunicado não estiver na agenda (§5.8.1). Vale a primeira leitura: abrir
   * de novo não move a data.
   */
  async registrarLeitura(
    comunicadoId: string,
    usuario: UsuarioAutenticado,
  ): Promise<ItemDaAgenda> {
    const comunicado = await this.carregarComunicado(comunicadoId, usuario);

    const agora = this.relogio.agora();
    const chave = this.chave(usuario.id, comunicadoId);

    const item = await this.prisma.itemAgenda.upsert({
      where: chave,
      create: {
        alunoId: usuario.id,
        comunicadoId,
        // Só é `true` no mesmo caso raro coberto em `dispensar`: obrigatório
        // cujo item de fan-out não existe.
        automatico: comunicado.nivel === NivelObrig.OBRIGATORIO,
        lidoEm: agora,
      },
      update: {},
      select: SELECAO_DE_ITEM,
    });

    if (item.lidoEm !== null) {
      return item;
    }

    return this.prisma.itemAgenda.update({
      where: chave,
      data: { lidoEm: agora },
      select: SELECAO_DE_ITEM,
    });
  }

  /**
   * Carrega o comunicado e aplica a mesma regra de `GET /comunicados/:id`: o
   * aluno só age sobre o que consegue abrir.
   */
  private async carregarComunicado(
    id: string,
    usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDaAgenda> {
    const comunicado = await this.prisma.comunicado.findFirst({
      where: { id, deletadoEm: null },
      select: {
        titulo: true,
        autorId: true,
        status: true,
        nivel: true,
        inicioExibicao: true,
        fimExibicao: true,
        inicioEvento: true,
        segmentos: { select: { cursoId: true, serie: true, turno: true } },
      },
    });

    if (comunicado === null) {
      throw new ComunicadoNaoEncontrado();
    }

    await this.politica.garantirPodeVer(comunicado, usuario);

    return comunicado;
  }

  private chave(
    alunoId: string,
    comunicadoId: string,
  ): Prisma.ItemAgendaWhereUniqueInput {
    return { alunoId_comunicadoId: { alunoId, comunicadoId } };
  }
}
