import { Injectable } from '@nestjs/common';
import { Curso, Prisma } from '@prisma/client';

import { AtualizarCursoDto, CriarCursoDto } from './dto/curso.dto';
import {
  CursoComAlunos,
  CursoDuplicado,
  CursoNaoEncontrado,
} from '../comum/erros/erros-de-dominio';
import { PrismaService } from '../comum/prisma/prisma.service';

/** Violação de constraint única no Postgres. */
const VIOLACAO_DE_UNICIDADE = 'P2002';

@Injectable()
export class CursosService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * `GET /cursos` — só os ativos, como diz a §5.3, a menos que se peçam também
   * os desativados (24/11/2026). O campo `ativo` vem em cada curso.
   */
  async listar(incluirInativos: boolean): Promise<Curso[]> {
    return this.prisma.curso.findMany({
      where: incluirInativos ? {} : { ativo: true },
      orderBy: [{ ativo: 'desc' }, { nome: 'asc' }],
    });
  }

  async buscar(id: string): Promise<Curso> {
    const curso = await this.prisma.curso.findUnique({ where: { id } });

    if (curso === null) {
      throw new CursoNaoEncontrado();
    }

    return curso;
  }

  async criar(dto: CriarCursoDto): Promise<Curso> {
    try {
      return await this.prisma.curso.create({ data: dto });
    } catch (erro: unknown) {
      throw this.traduzirDuplicidade(erro);
    }
  }

  async atualizar(id: string, dto: AtualizarCursoDto): Promise<Curso> {
    await this.buscar(id);

    try {
      return await this.prisma.curso.update({ where: { id }, data: dto });
    } catch (erro: unknown) {
      throw this.traduzirDuplicidade(erro);
    }
  }

  /**
   * `DELETE /cursos/:id` — a §5.3 manda bloquear quando há alunos vinculados.
   *
   * A checagem considera qualquer matrícula, de qualquer ano letivo: apagar o
   * curso quebraria o histórico de quem já passou por ele.
   */
  async excluir(id: string): Promise<void> {
    await this.buscar(id);

    const alunos = await this.prisma.perfilAluno.count({
      where: { cursoId: id },
    });

    if (alunos > 0) {
      throw new CursoComAlunos(
        `Este curso não pode ser excluído porque tem ${alunos} aluno(s) vinculado(s). Desative-o em vez de excluir.`,
        { alunosVinculados: alunos },
      );
    }

    await this.prisma.curso.delete({ where: { id } });
  }

  /** Transforma o P2002 do Prisma no erro de domínio, dizendo qual campo bateu. */
  private traduzirDuplicidade(erro: unknown): unknown {
    if (
      erro instanceof Prisma.PrismaClientKnownRequestError &&
      erro.code === VIOLACAO_DE_UNICIDADE
    ) {
      const alvo = erro.meta?.target;
      const campo = Array.isArray(alvo) ? String(alvo[0]) : 'nome';

      return new CursoDuplicado(
        campo === 'sigla'
          ? 'Já existe um curso com esta sigla.'
          : 'Já existe um curso com este nome.',
        { campo },
      );
    }

    return erro;
  }
}
