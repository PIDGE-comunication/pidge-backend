import { Injectable } from '@nestjs/common';
import {
  NivelObrig,
  Prisma,
  StatusComunicado,
  StatusItemAgenda,
} from '@prisma/client';

import { SegmentacaoService } from '../comunicados/segmentacao.service';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';
import { NotificacoesService } from '../notificacoes/notificacoes.service';
import { ALVOS } from '../notificacoes/tipos';

/**
 * Cliente do Prisma dentro ou fora de transação.
 *
 * O fan-out da publicação roda na mesma transação da mudança de status (§2.4),
 * então cada método aceita o `tx` de quem o chamou e cai no cliente normal
 * quando não recebe nenhum.
 */
type ClienteDeEscrita = Prisma.TransactionClient;

/** O que o fan-out precisa saber do comunicado. */
export interface ComunicadoDoFanOut {
  id: string;
  nivel: NivelObrig;
  /** Para o texto do aviso de obrigatório novo. */
  titulo: string;
  /** Evento que já terminou não gera aviso (§5.10.1). */
  fimEvento: Date | null;
}

export interface ResultadoDoFanOut {
  criados: number;
  removidos: number;
}

/** O aluno fez alguma coisa com o item — é o que não pode ser apagado (§5.8.3). */
const COM_INTERACAO = {
  OR: [
    { lidoEm: { not: null } },
    { marcadoEm: { not: null } },
    { status: StatusItemAgenda.DISPENSADO },
  ],
} satisfies Prisma.ItemAgendaWhereInput;

/**
 * Fan-out de agenda (§2.4).
 *
 * A agenda é materializada na escrita, não montada na leitura: publicar um
 * comunicado `OBRIGATORIO` cria um `ItemAgenda` `CONFIRMADO` para cada aluno do
 * público-alvo. A escala da escola (centenas a poucos milhares de alunos) torna
 * isso barato e deixa as consultas de agenda triviais.
 *
 * Duas regras decididas em 24/11/2026 (§5.8.3):
 *
 * - **O fan-out nunca apaga registro do aluno.** Quando um obrigatório deixa de
 *   valer para alguém, o item sem interação é apagado; o que tem leitura,
 *   marcação ou dispensa só sai da agenda (`automatico = false`) e a linha
 *   fica — é nela que mora a justificativa que a §10, item 6, manda guardar.
 * - **Quem ganha um obrigatório é avisado**, em qualquer caminho — publicação,
 *   edição, matrícula nova, reativação, transferência —, se o evento ainda não
 *   terminou.
 */
@Injectable()
export class FanOutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly segmentacao: SegmentacaoService,
    private readonly notificacoes: NotificacoesService,
    private readonly relogio: RelogioService,
  ) {}

  /**
   * Deixa a agenda igual ao público-alvo informado.
   *
   * Idempotente de propósito: publicar de novo, ou editar um comunicado já
   * publicado, chama isto e a agenda converge sem duplicar item nem perder
   * dispensa de quem continua no alcance.
   *
   * Só mexe nos itens automáticos. O que o aluno marcou por conta própria
   * (§2.3, nível `OPCIONAL`) é dele e não é apagado aqui.
   */
  async sincronizar(
    comunicado: ComunicadoDoFanOut,
    publicoAlvo: string[],
    tx: ClienteDeEscrita = this.prisma,
  ): Promise<ResultadoDoFanOut> {
    if (comunicado.nivel !== NivelObrig.OBRIGATORIO) {
      // Deixou de ser obrigatório: o que a publicação tinha criado sai da
      // agenda, porque `INFORMATIVO` não vai para a agenda e `OPCIONAL` só
      // entra por escolha do aluno (§2.3). Quem tinha marcado o opcional
      // antes de ele virar obrigatório continua com a marcação.
      const removidos = await this.retirar(
        { comunicadoId: comunicado.id },
        { manterMarcacao: comunicado.nivel === NivelObrig.OPCIONAL },
        tx,
      );

      return { criados: 0, removidos };
    }

    const jaTinham = await tx.itemAgenda.findMany({
      where: {
        comunicadoId: comunicado.id,
        automatico: true,
        alunoId: { in: publicoAlvo },
      },
      select: { alunoId: true },
    });

    const { count: criados } = await tx.itemAgenda.createMany({
      data: publicoAlvo.map((alunoId) => ({
        alunoId,
        comunicadoId: comunicado.id,
        status: StatusItemAgenda.CONFIRMADO,
        automatico: true,
      })),
      // Quem já tem o item — inclusive quem já dispensou — fica como está.
      skipDuplicates: true,
    });

    await this.assumirItensDoAluno(
      { comunicadoId: comunicado.id, alunoId: { in: publicoAlvo } },
      tx,
    );

    const jaTinhamIds = new Set(jaTinham.map((item) => item.alunoId));
    await this.avisarObrigatorio(
      publicoAlvo.filter((alunoId) => !jaTinhamIds.has(alunoId)),
      comunicado,
      tx,
    );

    // Quem saiu do público-alvo por uma reedição da segmentação perde o item —
    // ou, se fez alguma coisa com ele, só o tira da agenda.
    const removidos = await this.retirar(
      { comunicadoId: comunicado.id, alunoId: { notIn: publicoAlvo } },
      { manterMarcacao: false },
      tx,
    );

    return { criados, removidos };
  }

  /**
   * Tira o comunicado de todas as agendas.
   *
   * É o que a §5.4 pede em `despublicar` ("limpa agendas") e no `DELETE` de um
   * comunicado publicado ("remove itens de agenda"). `arquivar` não passa por
   * aqui: a mesma §5.4 manda manter o histórico.
   */
  async limpar(
    comunicadoId: string,
    tx: ClienteDeEscrita = this.prisma,
  ): Promise<number> {
    const { count } = await tx.itemAgenda.deleteMany({
      where: { comunicadoId },
    });

    return count;
  }

  /**
   * Replica na agenda de um aluno recém-matriculado os obrigatórios que já
   * estavam publicados (§2.4, "hook no cadastro").
   *
   * "Ainda vigentes" é lido como janela de exibição não encerrada: é o mesmo
   * recorte que decide o que o aluno enxerga no mural (§5.4), então ele não
   * recebe na agenda nada que não consiga abrir.
   */
  async replicarObrigatoriosVigentes(
    alunoId: string,
    anoLetivo: number,
    tx: ClienteDeEscrita = this.prisma,
  ): Promise<number> {
    const alcancam = await this.obrigatoriosVigentesQueAlcancam(
      alunoId,
      anoLetivo,
      tx,
    );

    if (alcancam === null) {
      return 0;
    }

    return this.criarItens(alunoId, alcancam, tx);
  }

  /**
   * Refaz a agenda de um aluno que mudou de público-alvo.
   *
   * É o caso da transferência de turma (`PATCH /usuarios/:id` troca curso,
   * série ou turno) e da reativação da conta (`PATCH /usuarios/:id/status`).
   * Ele ganha os obrigatórios vigentes da turma de agora e perde os da turma
   * antiga — mas só os que ainda estão em exibição: comunicado encerrado é
   * histórico e nunca é mexido (§5.8.3).
   *
   * Fica restrito ao ano letivo informado: matrícula de ano anterior é
   * histórico e não se mexe nela.
   */
  async ressincronizarAluno(
    alunoId: string,
    anoLetivo: number,
    tx: ClienteDeEscrita = this.prisma,
  ): Promise<ResultadoDoFanOut> {
    const alcancam = await this.obrigatoriosVigentesQueAlcancam(
      alunoId,
      anoLetivo,
      tx,
    );

    // Sem matrícula no ano não há recorte novo para comparar, e apagar a agenda
    // inteira não seria "ressincronizar" — seria perder histórico.
    if (alcancam === null) {
      return { criados: 0, removidos: 0 };
    }

    const removidos = await this.retirar(
      {
        alunoId,
        comunicadoId: { notIn: alcancam.map((comunicado) => comunicado.id) },
        comunicado: {
          anoLetivo,
          status: StatusComunicado.PUBLICADO,
          deletadoEm: null,
          fimExibicao: { gte: this.relogio.agora() },
        },
      },
      { manterMarcacao: false },
      tx,
    );

    return { criados: await this.criarItens(alunoId, alcancam, tx), removidos };
  }

  /**
   * Tira itens automáticos da agenda sem apagar o que o aluno fez (§5.8.3).
   *
   * Item com leitura, marcação ou dispensa vira registro (`automatico =
   * false`); o resto é apagado. `manterMarcacao` deixa na agenda quem tinha
   * marcado o comunicado por conta própria — só faz sentido quando ele volta
   * a ser `OPCIONAL` e o aluno continua no público.
   *
   * Devolve quantos itens saíram da agenda, apagados ou não.
   */
  private async retirar(
    where: Prisma.ItemAgendaWhereInput,
    opcoes: { manterMarcacao: boolean },
    tx: ClienteDeEscrita,
  ): Promise<number> {
    const automaticos = { ...where, automatico: true };

    const { count: preservados } = await tx.itemAgenda.updateMany({
      where: { AND: [automaticos, COM_INTERACAO] },
      data: opcoes.manterMarcacao
        ? { automatico: false }
        : { automatico: false, marcadoEm: null },
    });

    const { count: apagados } = await tx.itemAgenda.deleteMany({
      where: automaticos,
    });

    return preservados + apagados;
  }

  /**
   * Os obrigatórios publicados e ainda vigentes que alcançam a matrícula do
   * aluno naquele ano. `null` quando não há matrícula — que é diferente de uma
   * lista vazia, onde a matrícula existe e não casa com nada.
   */
  private async obrigatoriosVigentesQueAlcancam(
    alunoId: string,
    anoLetivo: number,
    tx: ClienteDeEscrita,
  ): Promise<ComunicadoDoFanOut[] | null> {
    const matricula = await tx.perfilAluno.findUnique({
      where: { usuarioId_anoLetivo: { usuarioId: alunoId, anoLetivo } },
      select: { cursoId: true, serie: true, turno: true },
    });

    if (matricula === null) {
      return null;
    }

    return tx.comunicado.findMany({
      where: {
        status: StatusComunicado.PUBLICADO,
        deletadoEm: null,
        nivel: NivelObrig.OBRIGATORIO,
        anoLetivo,
        fimExibicao: { gte: this.relogio.agora() },
        segmentos: this.segmentacao.segmentosQueAlcancam(matricula),
      },
      select: { id: true, nivel: true, titulo: true, fimEvento: true },
    });
  }

  private async criarItens(
    alunoId: string,
    comunicados: ComunicadoDoFanOut[],
    tx: ClienteDeEscrita,
  ): Promise<number> {
    const ids = comunicados.map((comunicado) => comunicado.id);

    const jaTinham = await tx.itemAgenda.findMany({
      where: { alunoId, automatico: true, comunicadoId: { in: ids } },
      select: { comunicadoId: true },
    });

    const { count } = await tx.itemAgenda.createMany({
      data: ids.map((comunicadoId) => ({
        alunoId,
        comunicadoId,
        status: StatusItemAgenda.CONFIRMADO,
        automatico: true,
      })),
      skipDuplicates: true,
    });

    await this.assumirItensDoAluno({ alunoId, comunicadoId: { in: ids } }, tx);

    const jaTinhamIds = new Set(jaTinham.map((item) => item.comunicadoId));
    for (const comunicado of comunicados) {
      if (!jaTinhamIds.has(comunicado.id)) {
        await this.avisarObrigatorio([alunoId], comunicado, tx);
      }
    }

    return count;
  }

  /**
   * Transforma em automático o item que o aluno já tinha num comunicado que é
   * obrigatório para ele.
   *
   * O `skipDuplicates` pula quem já tem linha, e desde a tarefa 6 a linha pode
   * ser do próprio aluno: registro de leitura ou marcação de quando o
   * comunicado ainda era `OPCIONAL` (§5.8.1). Sem isto, ele ficaria com um
   * obrigatório fora da agenda, ou com um que poderia desmarcar sem dispensa.
   * `lidoEm` e `marcadoEm` ficam como estão.
   */
  private async assumirItensDoAluno(
    where: Prisma.ItemAgendaWhereInput,
    tx: ClienteDeEscrita,
  ): Promise<void> {
    await tx.itemAgenda.updateMany({
      where: { ...where, automatico: false },
      data: { automatico: true },
    });
  }

  /**
   * `COMUNICADO_OBRIGATORIO` para quem acabou de ganhar o item (§5.10.1).
   * Evento que já terminou não gera aviso: não há mais o que fazer com ele.
   */
  private async avisarObrigatorio(
    alunos: string[],
    comunicado: ComunicadoDoFanOut,
    tx: ClienteDeEscrita,
  ): Promise<void> {
    if (
      alunos.length === 0 ||
      comunicado.fimEvento === null ||
      comunicado.fimEvento <= this.relogio.agora()
    ) {
      return;
    }

    await this.notificacoes.notificar(
      alunos,
      {
        tipo: 'COMUNICADO_OBRIGATORIO',
        titulo: 'Novo comunicado obrigatório',
        mensagem: `"${comunicado.titulo}" entrou na sua agenda.`,
        ...ALVOS.comunicado(comunicado.id),
      },
      tx,
    );
  }
}
