import { Injectable } from '@nestjs/common';
import {
  NivelObrig,
  Prisma,
  StatusItemAgenda,
} from '@prisma/client';

import {
  DispensaDto,
  TAMANHO_MINIMO_DA_JUSTIFICATIVA,
} from './dto/dispensa.dto';
import { ListarAgendaDto } from './dto/listar-agenda.dto';
import { montarIcs } from './ics';
import { ESTA_NA_AGENDA, ItemDeAgenda, SELECAO_DO_ITEM } from './tipos';
import type { UsuarioAutenticado } from '../auth/tipos';
import {
  ComunicadoNaoEncontrado,
  DispensaNaoPermitida,
  JustificativaObrigatoria,
  NivelIncompativel,
} from '../comum/erros/erros-de-dominio';
import { paginar, RespostaPaginada } from '../comum/paginacao/resposta-paginada';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';
import { ComunicadoPolicyService } from '../comunicados/comunicado-policy.service';

/** Quantos itens `GET /agenda/proximos` devolve (§5.8). */
export const TAMANHO_DOS_PROXIMOS = 5;

/** O que as rotas de escrita precisam saber do comunicado. */
interface ComunicadoDaAgenda {
  nivel: NivelObrig;
  inicioEvento: Date | null;
}

/**
 * Agenda do aluno e dispensas (§5.8, §5.8.1 e §6.4).
 *
 * Tudo aqui é sobre o `ItemAgenda` do próprio aluno logado. Item automático
 * (fan-out de `OBRIGATORIO`, §2.4) só muda de status, pela dispensa; quem o
 * cria e o apaga é o `FanOutService`. Item marcado pelo aluno é só dele.
 */
@Injectable()
export class AgendaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly politica: ComunicadoPolicyService,
    private readonly relogio: RelogioService,
  ) {}

  /** `GET /agenda`. */
  async listar(
    alunoId: string,
    filtros: ListarAgendaDto,
  ): Promise<RespostaPaginada<ItemDeAgenda>> {
    const comunicado: Prisma.ComunicadoWhereInput = { deletadoEm: null };

    // Sobreposição com [de, ate], sobre a janela do evento (§2.1).
    if (filtros.de !== undefined) comunicado.fimEvento = { gte: filtros.de };
    if (filtros.ate !== undefined) comunicado.inicioEvento = { lte: filtros.ate };

    const where: Prisma.ItemAgendaWhereInput = {
      alunoId,
      AND: [ESTA_NA_AGENDA],
      comunicado,
      ...(filtros.incluirDispensados
        ? {}
        : { status: StatusItemAgenda.CONFIRMADO }),
    };

    const [dados, total] = await this.prisma.$transaction([
      this.prisma.itemAgenda.findMany({
        where,
        select: SELECAO_DO_ITEM,
        orderBy: [
          { comunicado: { inicioEvento: filtros.ordem } },
          { id: 'asc' },
        ],
        skip: filtros.pular,
        take: filtros.limite,
      }),
      this.prisma.itemAgenda.count({ where }),
    ]);

    return paginar(dados, total, filtros.page, filtros.limite);
  }

  /**
   * `GET /agenda/proximos` — os próximos confirmados, para o dashboard.
   *
   * "Próximo" é evento que ainda não terminou (decidido em 01/10/2026): o que
   * está em andamento continua na lista até acabar.
   */
  async proximos(alunoId: string): Promise<ItemDeAgenda[]> {
    return this.prisma.itemAgenda.findMany({
      where: {
        alunoId,
        AND: [ESTA_NA_AGENDA],
        status: StatusItemAgenda.CONFIRMADO,
        comunicado: {
          deletadoEm: null,
          fimEvento: { gte: this.relogio.agora() },
        },
      },
      select: SELECAO_DO_ITEM,
      orderBy: [{ comunicado: { inicioEvento: 'asc' } }, { id: 'asc' }],
      take: TAMANHO_DOS_PROXIMOS,
    });
  }

  /**
   * `GET /agenda/exportar.ics` — feed dos `CONFIRMADO` com evento (§5.8.1).
   *
   * O `UID` sai do id do comunicado, não do item: o item é apagado e recriado
   * quando o comunicado é despublicado e republicado, e um `UID` novo faria o
   * calendário do aluno duplicar o evento em vez de atualizá-lo.
   */
  async exportarIcs(alunoId: string): Promise<string> {
    const itens = await this.prisma.itemAgenda.findMany({
      where: {
        alunoId,
        AND: [ESTA_NA_AGENDA],
        status: StatusItemAgenda.CONFIRMADO,
        comunicado: { deletadoEm: null, inicioEvento: { not: null } },
      },
      select: {
        comunicado: {
          select: {
            id: true,
            titulo: true,
            inicioEvento: true,
            fimEvento: true,
            local: true,
          },
        },
      },
      orderBy: [{ comunicado: { inicioEvento: 'asc' } }, { id: 'asc' }],
    });

    const eventos = itens.flatMap(({ comunicado }) =>
      // Evento com início tem fim (§5.4.1, validação 2); o teste é pelo tipo.
      comunicado.inicioEvento === null || comunicado.fimEvento === null
        ? []
        : [
            {
              uid: `${comunicado.id}@pidge`,
              inicio: comunicado.inicioEvento,
              fim: comunicado.fimEvento,
              titulo: comunicado.titulo,
              local: comunicado.local,
            },
          ],
    );

    return montarIcs(eventos, this.relogio.agora());
  }

  /**
   * `POST /comunicados/:id/agenda` — marca um `OPCIONAL`. Idempotente: marcar
   * de novo não mexe na data da primeira marcação.
   */
  async marcar(
    comunicadoId: string,
    usuario: UsuarioAutenticado,
  ): Promise<ItemDeAgenda> {
    const comunicado = await this.carregarComunicado(comunicadoId, usuario);

    if (comunicado.nivel !== NivelObrig.OPCIONAL) {
      throw new NivelIncompativel(
        'Só comunicados opcionais podem ser marcados na agenda.',
        { nivel: comunicado.nivel },
      );
    }

    // §2.1: sem evento não há o que ocupar na agenda.
    if (comunicado.inicioEvento === null) {
      throw new NivelIncompativel(
        'Este comunicado não tem evento para marcar na agenda.',
        { nivel: comunicado.nivel },
      );
    }

    const chave = { alunoId: usuario.id, comunicadoId };

    const existente = await this.prisma.itemAgenda.findUnique({
      where: { alunoId_comunicadoId: chave },
      select: SELECAO_DO_ITEM,
    });

    if (existente !== null && existente.marcadoEm !== null) {
      return existente;
    }

    const marcadoEm = this.relogio.agora();

    // O item pode já existir como registro de leitura: aí só ganha a marcação.
    return this.prisma.itemAgenda.upsert({
      where: { alunoId_comunicadoId: chave },
      create: { ...chave, automatico: false, marcadoEm },
      update: { marcadoEm },
      select: SELECAO_DO_ITEM,
    });
  }

  /**
   * `DELETE /comunicados/:id/agenda` — desmarca.
   *
   * Zera `marcadoEm` sem apagar a linha, para o `lidoEm` não ir junto
   * (§5.8.1). Obrigatório não sai por aqui: é o 422 que manda o cliente para o
   * fluxo de dispensa (§6.4).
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
      where: { alunoId: usuario.id, comunicadoId, automatico: false },
      data: { marcadoEm: null },
    });
  }

  /**
   * `POST /comunicados/:id/dispensa` — o aluno avisa que não vai (§6.4).
   *
   * O item não sai da agenda: muda para `DISPENSADO` e guarda a justificativa
   * (§2.3). Notificar o autor e gravar `LogAuditoria` são da tarefa 9.
   */
  async dispensar(
    comunicadoId: string,
    dto: DispensaDto,
    usuario: UsuarioAutenticado,
  ): Promise<ItemDeAgenda> {
    const comunicado = await this.carregarComunicado(comunicadoId, usuario);

    this.garantirObrigatorio(comunicado);

    const justificativa = (dto.justificativa ?? '').trim();

    if (justificativa.length < TAMANHO_MINIMO_DA_JUSTIFICATIVA) {
      throw new JustificativaObrigatoria();
    }

    const chave = { alunoId: usuario.id, comunicadoId };
    const dispensa = {
      status: StatusItemAgenda.DISPENSADO,
      justificativa,
      dispensadoEm: this.relogio.agora(),
    };

    // O item quase sempre existe, vindo do fan-out. Quando não existe — conta
    // que estava desativada no dia da publicação, por exemplo — ele nasce aqui
    // como o fan-out o teria criado, já dispensado.
    return this.prisma.itemAgenda.upsert({
      where: { alunoId_comunicadoId: chave },
      create: { ...chave, automatico: true, ...dispensa },
      update: dispensa,
      select: SELECAO_DO_ITEM,
    });
  }

  /**
   * `DELETE /comunicados/:id/dispensa` — volta a `CONFIRMADO` e limpa a
   * justificativa. Sem dispensa para cancelar, não faz nada.
   */
  async cancelarDispensa(
    comunicadoId: string,
    usuario: UsuarioAutenticado,
  ): Promise<void> {
    await this.carregarComunicado(comunicadoId, usuario);

    await this.prisma.itemAgenda.updateMany({
      where: {
        alunoId: usuario.id,
        comunicadoId,
        status: StatusItemAgenda.DISPENSADO,
      },
      data: {
        status: StatusItemAgenda.CONFIRMADO,
        justificativa: null,
        dispensadoEm: null,
      },
    });
  }

  /**
   * `POST /comunicados/:id/leitura` — grava `lidoEm`, criando o item se não
   * houver (§5.8.1). Vale a primeira leitura: reler não muda a data.
   *
   * O item criado aqui nasce sem `marcadoEm`, e por isso fora da agenda — é o
   * que mantém `INFORMATIVO` e `OPCIONAL` não marcado longe dela (§2.3).
   */
  async registrarLeitura(
    comunicadoId: string,
    usuario: UsuarioAutenticado,
  ): Promise<ItemDeAgenda> {
    const comunicado = await this.carregarComunicado(comunicadoId, usuario);

    const chave = { alunoId: usuario.id, comunicadoId };

    const existente = await this.prisma.itemAgenda.findUnique({
      where: { alunoId_comunicadoId: chave },
      select: SELECAO_DO_ITEM,
    });

    if (existente !== null && existente.lidoEm !== null) {
      return existente;
    }

    const lidoEm = this.relogio.agora();

    return this.prisma.itemAgenda.upsert({
      where: { alunoId_comunicadoId: chave },
      create: {
        ...chave,
        // Obrigatório está sempre na agenda (§2.3): se o fan-out não alcançou
        // este aluno, a leitura não pode criar um obrigatório fora dela.
        automatico: comunicado.nivel === NivelObrig.OBRIGATORIO,
        lidoEm,
      },
      update: { lidoEm },
      select: SELECAO_DO_ITEM,
    });
  }

  /**
   * Carrega o comunicado e aplica a mesma checagem de `GET /comunicados/:id`:
   * publicado, em exibição e direcionado à turma do aluno. Nenhuma rota de
   * escrita da agenda age sobre comunicado que o aluno não possa abrir.
   */
  private async carregarComunicado(
    id: string,
    usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDaAgenda> {
    const comunicado = await this.prisma.comunicado.findFirst({
      where: { id, deletadoEm: null },
      select: {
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

  private garantirObrigatorio(comunicado: ComunicadoDaAgenda): void {
    if (comunicado.nivel !== NivelObrig.OBRIGATORIO) {
      throw new NivelIncompativel(
        'Só comunicados obrigatórios têm dispensa.',
        { nivel: comunicado.nivel },
      );
    }
  }
}
