import { Injectable } from '@nestjs/common';
import { Papel, Serie, StatusComunicado, Turno } from '@prisma/client';

import { SegmentacaoService, Segmento } from './segmentacao.service';
import { AnosLetivosService } from '../anos-letivos/anos-letivos.service';
import { permissoesDe } from '../auth/permissoes';
import {
  AguardandoAutorizacao,
  NaoEAutor,
  SemPermissao,
} from '../comum/erros/erros-de-dominio';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';
import type { UsuarioAutenticado } from '../auth/tipos';

/** O mínimo que a política precisa saber sobre o comunicado. */
export interface ComunicadoParaPolitica {
  /**
   * Com o id, `garantirPodeVer` também deixa o aluno abrir o que está na
   * agenda dele fora da janela de exibição ou já arquivado (§5.8.3).
   */
  id?: string;
  autorId: string;
  status: StatusComunicado;
  inicioExibicao: Date;
  fimExibicao: Date;
  segmentos: Segmento[];
}

/** O que o aluno ainda abre pela agenda, mesmo sem poder agir (§5.8.3). */
const STATUS_VISIVEIS_NA_AGENDA: readonly StatusComunicado[] = [
  StatusComunicado.PUBLICADO,
  StatusComunicado.ARQUIVADO,
];

/**
 * Posse e escopo por recurso — o `PolicyGuard` da §4, realizado como service.
 *
 * Virou service, e não guard, porque toda regra aqui depende do recurso já
 * carregado: um guard teria que buscar o comunicado no banco só para decidir, e
 * o service buscaria de novo para trabalhar. Ver docs/pendencias-tecnicas.md,
 * item 1.
 */
@Injectable()
export class ComunicadoPolicyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly segmentacao: SegmentacaoService,
    private readonly anosLetivos: AnosLetivosService,
    private readonly relogio: RelogioService,
  ) {}

  /**
   * Quem pode **abrir** um comunicado — `GET /comunicados/:id`, os anexos dele
   * e o registro de leitura.
   *
   * Gestão vê tudo (§7). Aluno vê o que pode agir sobre (`garantirPodeAgir`) e,
   * além disso, o que está na agenda dele — mesmo fora da janela de exibição
   * ou já arquivado (decidido em 24/11/2026, §5.8.3). Sem isso, o histórico da
   * agenda mostraria eventos que o aluno não consegue abrir.
   */
  async garantirPodeVer(
    comunicado: ComunicadoParaPolitica,
    usuario: UsuarioAutenticado,
  ): Promise<void> {
    if (usuario.papel !== Papel.ALUNO) {
      return;
    }

    const motivo = await this.motivoParaNaoAgir(comunicado, usuario.id);

    if (motivo === null) {
      return;
    }

    const visivelNaAgenda =
      comunicado.id !== undefined &&
      STATUS_VISIVEIS_NA_AGENDA.includes(comunicado.status) &&
      (await this.estaNaAgendaDe(usuario.id, comunicado.id));

    if (!visivelNaAgenda) {
      throw new SemPermissao(motivo);
    }
  }

  /**
   * Quem pode **agir** sobre um comunicado: marcar, desmarcar, dispensar e
   * cancelar dispensa (§5.8.2). Aluno só age sobre publicado, dentro da janela
   * de exibição e direcionado à turma dele. Arquivado é só leitura.
   */
  async garantirPodeAgir(
    comunicado: ComunicadoParaPolitica,
    usuario: UsuarioAutenticado,
  ): Promise<void> {
    if (usuario.papel !== Papel.ALUNO) {
      return;
    }

    const motivo = await this.motivoParaNaoAgir(comunicado, usuario.id);

    if (motivo !== null) {
      throw new SemPermissao(motivo);
    }
  }

  /** `null` quando o aluno pode agir; senão, a mensagem do 403. */
  private async motivoParaNaoAgir(
    comunicado: ComunicadoParaPolitica,
    alunoId: string,
  ): Promise<string | null> {
    if (comunicado.status !== StatusComunicado.PUBLICADO) {
      return 'Este comunicado não está publicado.';
    }

    const agora = this.relogio.agora();
    if (agora < comunicado.inicioExibicao || agora > comunicado.fimExibicao) {
      return 'Este comunicado não está mais em exibição.';
    }

    if (!(await this.alunoEstaNoPublico(alunoId, comunicado.segmentos))) {
      return 'Este comunicado não é direcionado à sua turma.';
    }

    return null;
  }

  /** A regra da §5.8.1: automático ou marcado pelo aluno. */
  private async estaNaAgendaDe(
    alunoId: string,
    comunicadoId: string,
  ): Promise<boolean> {
    const item = await this.prisma.itemAgenda.findFirst({
      where: {
        alunoId,
        comunicadoId,
        OR: [{ automatico: true }, { marcadoEm: { not: null } }],
      },
      select: { id: true },
    });

    return item !== null;
  }

  /**
   * Quem pode editar ou excluir. Super Admin passa por cima; Admin e Grêmio só
   * mexem no que é deles (§7, "Editar comunicado de terceiro").
   */
  garantirPodeEditar(
    comunicado: ComunicadoParaPolitica,
    usuario: UsuarioAutenticado,
  ): void {
    if (usuario.papel === Papel.SUPER_ADMIN) {
      return;
    }

    if (usuario.papel === Papel.ALUNO) {
      throw new SemPermissao();
    }

    if (comunicado.autorId !== usuario.id) {
      throw new NaoEAutor();
    }
  }

  /**
   * Quem pode publicar (§5.4: "AD, ou GR com `AUTORIZADO`").
   *
   * Quem não tem `publicarDireto` na matriz da §7 — hoje só o grêmio — precisa
   * que o comunicado já esteja `AUTORIZADO`. Vem antes da checagem de
   * transição: a tabela 4.1 é explícita em responder `AGUARDANDO_AUTORIZACAO`
   * ao "grêmio tentando publicar sem aprovação", e não `TRANSICAO_INVALIDA`.
   *
   * A posse continua sendo de `garantirPodeEditar`; aqui só se decide o papel.
   */
  garantirPodePublicar(
    comunicado: ComunicadoParaPolitica,
    usuario: UsuarioAutenticado,
  ): void {
    if (permissoesDe(usuario.papel).publicarDireto) {
      return;
    }

    if (comunicado.status !== StatusComunicado.AUTORIZADO) {
      throw new AguardandoAutorizacao(undefined, { status: comunicado.status });
    }
  }

  /** O aluno casa com pelo menos um segmento, no ano letivo corrente? */
  private async alunoEstaNoPublico(
    alunoId: string,
    segmentos: Segmento[],
  ): Promise<boolean> {
    const anoLetivo = await this.anosLetivos.anoCorrente();

    const matricula = await this.prisma.perfilAluno.findUnique({
      where: { usuarioId_anoLetivo: { usuarioId: alunoId, anoLetivo } },
      select: { cursoId: true, serie: true, turno: true },
    });

    // Sem matrícula no ano corrente, o aluno não é público-alvo de nada — é o
    // caso do formando que continua com conta.
    if (matricula === null) {
      return false;
    }

    const doAluno: Segmento = {
      cursoId: matricula.cursoId,
      serie: matricula.serie satisfies Serie,
      turno: matricula.turno satisfies Turno,
    };

    return segmentos.some((segmento) =>
      this.segmentacao.seIntersectam(segmento, doAluno),
    );
  }
}
