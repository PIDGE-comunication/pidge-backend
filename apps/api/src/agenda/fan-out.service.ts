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
}

export interface ResultadoDoFanOut {
  criados: number;
  removidos: number;
}

/**
 * Fan-out de agenda (§2.4).
 *
 * A agenda é materializada na escrita, não montada na leitura: publicar um
 * comunicado `OBRIGATORIO` cria um `ItemAgenda` `CONFIRMADO` para cada aluno do
 * público-alvo. A escala da escola (centenas a poucos milhares de alunos) torna
 * isso barato e deixa as consultas de agenda triviais.
 */
@Injectable()
export class FanOutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly segmentacao: SegmentacaoService,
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
      // agenda, porque nível `INFORMATIVO` não vai para a agenda e `OPCIONAL`
      // só entra por escolha do aluno (§2.3).
      const { count } = await tx.itemAgenda.deleteMany({
        where: { comunicadoId: comunicado.id, automatico: true },
      });

      return { criados: 0, removidos: count };
    }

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

    // Quem saiu do público-alvo por uma reedição da segmentação perde o item.
    const { count: removidos } = await tx.itemAgenda.deleteMany({
      where: {
        comunicadoId: comunicado.id,
        automatico: true,
        alunoId: { notIn: publicoAlvo },
      },
    });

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
   * É o caso da transferência de turma: `PATCH /usuarios/:id` troca curso,
   * série ou turno e o aluno passa a pertencer a outro recorte. Ele perde os
   * obrigatórios da turma antiga e ganha os da nova, como se tivesse sido
   * matriculado ali desde o começo.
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

    const { count: removidos } = await tx.itemAgenda.deleteMany({
      where: {
        alunoId,
        automatico: true,
        comunicado: { anoLetivo },
        comunicadoId: { notIn: alcancam },
      },
    });

    return { criados: await this.criarItens(alunoId, alcancam, tx), removidos };
  }

  /**
   * Ids dos obrigatórios publicados e ainda vigentes que alcançam a matrícula
   * do aluno naquele ano. `null` quando não há matrícula — que é diferente de
   * uma lista vazia, onde a matrícula existe e não casa com nada.
   */
  private async obrigatoriosVigentesQueAlcancam(
    alunoId: string,
    anoLetivo: number,
    tx: ClienteDeEscrita,
  ): Promise<string[] | null> {
    const matricula = await tx.perfilAluno.findUnique({
      where: { usuarioId_anoLetivo: { usuarioId: alunoId, anoLetivo } },
      select: { cursoId: true, serie: true, turno: true },
    });

    if (matricula === null) {
      return null;
    }

    const comunicados = await tx.comunicado.findMany({
      where: {
        status: StatusComunicado.PUBLICADO,
        deletadoEm: null,
        nivel: NivelObrig.OBRIGATORIO,
        anoLetivo,
        fimExibicao: { gte: this.relogio.agora() },
        segmentos: this.segmentacao.segmentosQueAlcancam(matricula),
      },
      select: { id: true },
    });

    return comunicados.map((comunicado) => comunicado.id);
  }

  private async criarItens(
    alunoId: string,
    comunicadosIds: string[],
    tx: ClienteDeEscrita,
  ): Promise<number> {
    const { count } = await tx.itemAgenda.createMany({
      data: comunicadosIds.map((comunicadoId) => ({
        alunoId,
        comunicadoId,
        status: StatusItemAgenda.CONFIRMADO,
        automatico: true,
      })),
      skipDuplicates: true,
    });

    await this.assumirItensDoAluno(
      { alunoId, comunicadoId: { in: comunicadosIds } },
      tx,
    );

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
}
