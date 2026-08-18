import { Injectable } from '@nestjs/common';
import { Papel, Prisma, Serie, Turno } from '@prisma/client';

import { AnosLetivosService } from '../anos-letivos/anos-letivos.service';
import { PrismaService } from '../comum/prisma/prisma.service';

/** Tripla da §2.2. `null` em qualquer dimensão significa "todos". */
export interface Segmento {
  cursoId: string | null;
  serie: Serie | null;
  turno: Turno | null;
}

export interface QuebraPorCurso {
  cursoId: string;
  nome: string;
  sigla: string;
  totalAlunos: number;
}

/** Resposta de `POST /segmentos/previa` (§5.3). */
export interface AlcanceDaSegmentacao {
  totalAlunos: number;
  quebraPorCurso: QuebraPorCurso[];
  anoLetivo: number;
}

@Injectable()
export class SegmentacaoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly anosLetivos: AnosLetivosService,
  ) {}

  /**
   * Converte a lista de segmentos no filtro de matrículas.
   *
   * Um aluno entra se casar com **pelo menos um** segmento — daí o `OR`. Dentro
   * de cada segmento, dimensão nula simplesmente não filtra, que é como `null`
   * vira "todos". Segmento `(null, null, null)` produz `{}` e casa com a escola
   * inteira.
   */
  filtroDeMatriculas(
    segmentos: Segmento[],
    anoLetivo: number,
  ): Prisma.PerfilAlunoWhereInput {
    const base: Prisma.PerfilAlunoWhereInput = {
      anoLetivo,
      // Conta desativada ou excluída não é público-alvo de nada.
      usuario: { papel: Papel.ALUNO, ativo: true, deletadoEm: null },
    };

    const clausulas = segmentos.map((segmento) => ({
      ...(segmento.cursoId !== null ? { cursoId: segmento.cursoId } : {}),
      ...(segmento.serie !== null ? { serie: segmento.serie } : {}),
      ...(segmento.turno !== null ? { turno: segmento.turno } : {}),
    }));

    // Segmento com as três dimensões nulas é a escola inteira, e produz uma
    // cláusula vazia. Não dá para deixá-la dentro do `OR`: o Prisma trata
    // objeto vazio em `OR` como condição que não casa com nada, e o caso mais
    // comum de todos — comunicado para a escola inteira — resolveria para zero
    // aluno. Quando ele aparece, a restrição de segmento simplesmente sai.
    if (clausulas.some((clausula) => Object.keys(clausula).length === 0)) {
      return base;
    }

    return { ...base, OR: clausulas };
  }

  /**
   * Filtro de `Comunicado.segmentos` que casa com a matrícula de um aluno.
   *
   * É o caminho inverso de `filtroDeMatriculas`: em vez de "que alunos este
   * comunicado alcança", responde "que comunicados alcançam este aluno". O
   * escopo de leitura do aluno (§5.4) e o fan-out do aluno novo (§2.4) fazem o
   * mesmo recorte, então ele mora aqui uma vez só.
   */
  segmentosQueAlcancam(
    matricula: Segmento,
  ): Prisma.SegmentoAlvoListRelationFilter {
    return {
      some: {
        AND: [
          { OR: [{ cursoId: null }, { cursoId: matricula.cursoId }] },
          { OR: [{ serie: null }, { serie: matricula.serie }] },
          { OR: [{ turno: null }, { turno: matricula.turno }] },
        ],
      },
    };
  }

  /** Ids dos alunos atingidos. É o público-alvo do fan-out de agenda (§2.4). */
  async resolverPublicoAlvo(
    segmentos: Segmento[],
    anoLetivo?: number,
  ): Promise<string[]> {
    const ano = anoLetivo ?? (await this.anosLetivos.anoCorrente());

    const matriculas = await this.prisma.perfilAluno.findMany({
      where: this.filtroDeMatriculas(segmentos, ano),
      select: { usuarioId: true },
    });

    // Uma matrícula por aluno por ano, então não há repetição a limpar.
    return matriculas.map((matricula) => matricula.usuarioId);
  }

  async contarAlcance(
    segmentos: Segmento[],
    anoLetivo?: number,
  ): Promise<number> {
    const ano = anoLetivo ?? (await this.anosLetivos.anoCorrente());

    return this.prisma.perfilAluno.count({
      where: this.filtroDeMatriculas(segmentos, ano),
    });
  }

  /**
   * `POST /segmentos/previa` — o alcance mostrado no formulário antes de publicar.
   */
  async calcularAlcance(
    segmentos: Segmento[],
    anoLetivo?: number,
  ): Promise<AlcanceDaSegmentacao> {
    const ano = anoLetivo ?? (await this.anosLetivos.anoCorrente());
    const where = this.filtroDeMatriculas(segmentos, ano);

    const [porCurso, cursos] = await Promise.all([
      this.prisma.perfilAluno.groupBy({
        by: ['cursoId'],
        where,
        _count: { _all: true },
      }),
      this.prisma.curso.findMany({
        select: { id: true, nome: true, sigla: true },
      }),
    ]);

    const nomesPorId = new Map(cursos.map((curso) => [curso.id, curso]));

    const quebraPorCurso: QuebraPorCurso[] = porCurso
      .map((linha) => {
        const curso = nomesPorId.get(linha.cursoId);
        return {
          cursoId: linha.cursoId,
          nome: curso?.nome ?? '(curso removido)',
          sigla: curso?.sigla ?? '?',
          totalAlunos: linha._count._all,
        };
      })
      .sort((a, b) => a.sigla.localeCompare(b.sigla, 'pt-BR'));

    const totalAlunos = quebraPorCurso.reduce(
      (soma, curso) => soma + curso.totalAlunos,
      0,
    );

    return { totalAlunos, quebraPorCurso, anoLetivo: ano };
  }

  /**
   * Dois segmentos se intersectam se, em cada dimensão, um dos lados é `null`
   * **ou** os valores são iguais (§2.2).
   *
   * É a regra que a detecção de conflito da tarefa 7 vai usar; fica aqui porque
   * é a mesma semântica de segmentação, e não uma regra de conflito.
   */
  seIntersectam(a: Segmento, b: Segmento): boolean {
    return (
      this.dimensaoCompativel(a.cursoId, b.cursoId) &&
      this.dimensaoCompativel(a.serie, b.serie) &&
      this.dimensaoCompativel(a.turno, b.turno)
    );
  }

  /** Existe par compatível entre duas listas de segmentos? */
  publicosSeCruzam(a: Segmento[], b: Segmento[]): boolean {
    return a.some((umDeA) => b.some((umDeB) => this.seIntersectam(umDeA, umDeB)));
  }

  private dimensaoCompativel<T>(a: T | null, b: T | null): boolean {
    return a === null || b === null || a === b;
  }
}
