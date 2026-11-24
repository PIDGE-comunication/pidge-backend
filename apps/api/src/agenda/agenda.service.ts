import { Injectable } from '@nestjs/common';
import {
  NivelObrig,
  Prisma,
  StatusComunicado,
  StatusItemAgenda,
} from '@prisma/client';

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
import { ALVOS } from '../notificacoes/tipos';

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
      status: true,
      // Arquivar não deixa o comunicado ser editado, então `atualizadoEm` de
      // um arquivado é a hora do arquivamento — é com ela que se sabe se o
      // evento foi cancelado ou já tinha acontecido.
      atualizadoEm: true,
    },
  },
} satisfies Prisma.ItemAgendaSelect;

type RegistroDeItem = Prisma.ItemAgendaGetPayload<{
  select: typeof SELECAO_DE_ITEM;
}>;

/**
 * Arquivado antes de o evento começar = evento cancelado (decidido em
 * 24/11/2026, §5.8.3). Arquivado depois — inclusive pela rotina de fim da
 * exibição — é só histórico de um evento que aconteceu.
 */
export function eventoFoiCancelado(comunicado: {
  status: StatusComunicado;
  inicioEvento: Date | null;
  atualizadoEm: Date;
}): boolean {
  return (
    comunicado.status === StatusComunicado.ARQUIVADO &&
    comunicado.inicioEvento !== null &&
    comunicado.atualizadoEm < comunicado.inicioEvento
  );
}

function paraItem(registro: RegistroDeItem): ItemDaAgenda {
  const { atualizadoEm: _atualizadoEm, ...comunicado } = registro.comunicado;

  return {
    ...registro,
    comunicado: {
      ...comunicado,
      eventoCancelado: eventoFoiCancelado(registro.comunicado),
    },
  };
}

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
  id: string;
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
    // O arquivado continua aqui, como histórico; o front distingue o
    // cancelado por `comunicado.eventoCancelado`.
    const registros = await this.prisma.itemAgenda.findMany({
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

    return registros.map(paraItem);
  }

  /**
   * `GET /agenda/proximos` — os 5 próximos confirmados, para o dashboard.
   *
   * "Próximo" é o evento que ainda não terminou: o que está acontecendo agora
   * continua na lista até acabar. Só de comunicado publicado: arquivar cancela
   * o evento futuro (§5.8.3).
   */
  async proximos(usuario: UsuarioAutenticado): Promise<ItemDaAgenda[]> {
    const registros = await this.prisma.itemAgenda.findMany({
      where: {
        alunoId: usuario.id,
        ...ESTA_NA_AGENDA,
        status: StatusItemAgenda.CONFIRMADO,
        comunicado: {
          deletadoEm: null,
          status: StatusComunicado.PUBLICADO,
          inicioEvento: { not: null },
          fimEvento: { gte: this.relogio.agora() },
        },
      },
      select: SELECAO_DE_ITEM,
      orderBy: ORDEM_DO_EVENTO,
      take: QUANTOS_PROXIMOS,
    });

    return registros.map(paraItem);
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
        cancelado: eventoFoiCancelado(item.comunicado),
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
    const comunicado = await this.carregarComunicado(comunicadoId, usuario, 'agir');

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
      return paraItem(item);
    }

    // A linha pode ser a de um obrigatório dispensado que virou opcional
    // (§5.8.3): marcar é o aluno dizendo que vai, então a dispensa antiga cai.
    return paraItem(
      await this.prisma.itemAgenda.update({
        where: chave,
        data: {
          marcadoEm: agora,
          status: StatusItemAgenda.CONFIRMADO,
          justificativa: null,
          dispensadoEm: null,
        },
        select: SELECAO_DE_ITEM,
      }),
    );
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
    const comunicado = await this.carregarComunicado(comunicadoId, usuario, 'agir');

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
    const comunicado = await this.carregarComunicado(comunicadoId, usuario, 'agir');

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
          ...ALVOS.participantes(comunicadoId),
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

      return paraItem(item);
    });
  }

  /** `DELETE /comunicados/:id/dispensa` — volta a `CONFIRMADO`. Idempotente. */
  async cancelarDispensa(
    comunicadoId: string,
    usuario: UsuarioAutenticado,
  ): Promise<void> {
    await this.carregarComunicado(comunicadoId, usuario, 'agir');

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
    // Ler é "abrir": vale também para o arquivado que está na agenda (§5.8.3).
    const comunicado = await this.carregarComunicado(comunicadoId, usuario, 'ver');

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

    // Quem abriu o comunicado já viu os avisos dele — inclusive os que
    // chegaram depois da primeira leitura, como uma mudança de horário.
    await this.notificacoes.marcarLidasDaEntidade(
      usuario.id,
      'Comunicado',
      comunicadoId,
    );

    if (item.lidoEm !== null) {
      return paraItem(item);
    }

    return paraItem(
      await this.prisma.itemAgenda.update({
        where: chave,
        data: { lidoEm: agora },
        select: SELECAO_DE_ITEM,
      }),
    );
  }

  /**
   * Carrega o comunicado e aplica a política do aluno: `ver` é a regra de
   * `GET /comunicados/:id` (inclui o arquivado que está na agenda); `agir` é
   * a de marcar e dispensar, só sobre o publicado em exibição (§5.8.3).
   */
  private async carregarComunicado(
    id: string,
    usuario: UsuarioAutenticado,
    modo: 'ver' | 'agir',
  ): Promise<ComunicadoDaAgenda> {
    const comunicado = await this.prisma.comunicado.findFirst({
      where: { id, deletadoEm: null },
      select: {
        id: true,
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

    if (modo === 'ver') {
      await this.politica.garantirPodeVer(comunicado, usuario);
    } else {
      await this.politica.garantirPodeAgir(comunicado, usuario);
    }

    return comunicado;
  }

  private chave(
    alunoId: string,
    comunicadoId: string,
  ): Prisma.ItemAgendaWhereUniqueInput {
    return { alunoId_comunicadoId: { alunoId, comunicadoId } };
  }
}
