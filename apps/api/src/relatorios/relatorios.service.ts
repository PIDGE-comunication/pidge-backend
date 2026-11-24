import { Injectable } from '@nestjs/common';
import { NivelObrig, Prisma, StatusComunicado } from '@prisma/client';

import {
  ExportarParticipantesDto,
  FiltrosDeParticipantesDto,
  ListarParticipantesDto,
} from './dto/participantes.dto';
import {
  contarEngajamento,
  filtrarParticipantes,
  ordenarParticipantes,
  quebrarPorTurma,
  RegistroDoAluno,
  statusDoParticipante,
  temInteracao,
} from './engajamento';
import {
  gerarCsv,
  gerarXlsx,
  linhasDaExportacao,
  nomeDoArquivo,
} from './planilha-de-participantes';
import type {
  ArquivoExportado,
  MetricasDoComunicado,
  Participante,
  TurmaDoParticipante,
} from './tipos';
import { codigoDaTurma } from './turma';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioAutenticado } from '../auth/tipos';
import {
  ComunicadoNaoEncontrado,
  RelatorioIndisponivel,
} from '../comum/erros/erros-de-dominio';
import { paginar, RespostaPaginada } from '../comum/paginacao/resposta-paginada';
import { PrismaService } from '../comum/prisma/prisma.service';
import {
  ComunicadoParaPolitica,
  ComunicadoPolicyService,
} from '../comunicados/comunicado-policy.service';
import { SegmentacaoService } from '../comunicados/segmentacao.service';

/** Só estes têm o que relatar: antes da publicação ninguém tem agenda. */
const STATUS_COM_RELATORIO: readonly StatusComunicado[] = [
  StatusComunicado.PUBLICADO,
  StatusComunicado.ARQUIVADO,
];

const MIME_DO_FORMATO = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
} as const;

const SELECAO_DA_TURMA = {
  cursoId: true,
  serie: true,
  turno: true,
  curso: { select: { id: true, nome: true, sigla: true } },
} satisfies Prisma.PerfilAlunoSelect;

const SELECAO_DO_ALUNO = {
  id: true,
  nome: true,
  matricula: true,
  ativo: true,
} satisfies Prisma.UsuarioSelect;

type TurmaDoBanco = Prisma.PerfilAlunoGetPayload<{
  select: typeof SELECAO_DA_TURMA;
}>;

type AlunoDoBanco = Prisma.UsuarioGetPayload<{
  select: typeof SELECAO_DO_ALUNO;
}>;

interface ComunicadoDoRelatorio extends ComunicadoParaPolitica {
  id: string;
  titulo: string;
  nivel: NivelObrig;
  anoLetivo: number;
}

/**
 * Relatórios de engajamento (§5.9 e §5.9.1).
 *
 * A lista nominal parte das **matrículas** do público, e não de `ItemAgenda`:
 * aluno que nunca abriu um informativo não tem item, e mesmo assim é público.
 * Por cima dela entram os que saíram do público mas deixaram registro.
 *
 * A escala é a de uma escola — centenas a poucos milhares de alunos por
 * comunicado —, então o universo é montado inteiro em memória e filtrado,
 * ordenado e paginado aqui. É o que garante que lista, exportação e métricas
 * contem exatamente a mesma coisa.
 */
@Injectable()
export class RelatoriosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly segmentacao: SegmentacaoService,
    private readonly politica: ComunicadoPolicyService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** `GET /comunicados/:id/participantes` — autor e Super Admin. */
  async participantes(
    id: string,
    filtros: ListarParticipantesDto,
    usuario: UsuarioAutenticado,
  ): Promise<RespostaPaginada<Participante>> {
    const lista = await this.listaFiltrada(id, filtros, usuario);
    const pagina = lista.participantes.slice(
      filtros.pular,
      filtros.pular + filtros.limite,
    );

    return paginar(pagina, lista.participantes.length, filtros.page, filtros.limite);
  }

  /**
   * `GET /comunicados/:id/participantes/exportar` — a mesma lista, inteira.
   *
   * Cada exportação vai para o log de auditoria (§5.9.1): é a lista nominal
   * com as justificativas saindo do sistema. O log guarda quem, em que
   * formato, com que filtros e quantas linhas — nunca o conteúdo.
   */
  async exportar(
    id: string,
    filtros: ExportarParticipantesDto,
    usuario: UsuarioAutenticado,
  ): Promise<ArquivoExportado> {
    const { comunicado, participantes } = await this.listaFiltrada(
      id,
      filtros,
      usuario,
    );

    const linhas = linhasDaExportacao(participantes);
    const conteudo =
      filtros.formato === 'csv' ? gerarCsv(linhas) : await gerarXlsx(linhas);

    await this.auditoria.registrar({
      acao: 'PARTICIPANTES_EXPORTADOS',
      entidade: 'Comunicado',
      entidadeId: comunicado.id,
      atorId: usuario.id,
      depois: {
        formato: filtros.formato,
        linhas: linhas.length,
        filtros: this.filtrosParaLog(filtros),
      },
    });

    return {
      nomeArquivo: nomeDoArquivo(comunicado.titulo, filtros.formato),
      mimeType: MIME_DO_FORMATO[filtros.formato],
      conteudo,
    };
  }

  /**
   * `GET /comunicados/:id/metricas` — qualquer gestor (§5.9). Só números, sem
   * nome de ninguém, então não precisa de posse.
   */
  async metricas(id: string): Promise<MetricasDoComunicado> {
    const comunicado = await this.carregar(id);
    this.garantirDisponivel(comunicado);

    const participantes = await this.montarParticipantes(comunicado);

    return {
      comunicadoId: comunicado.id,
      nivel: comunicado.nivel,
      status: comunicado.status,
      ...contarEngajamento(participantes),
      quebraPorTurma: quebrarPorTurma(participantes),
    };
  }

  private async listaFiltrada(
    id: string,
    filtros: FiltrosDeParticipantesDto,
    usuario: UsuarioAutenticado,
  ): Promise<{ comunicado: ComunicadoDoRelatorio; participantes: Participante[] }> {
    const comunicado = await this.carregar(id);

    // A lista nominal com justificativas é o dado mais sensível do sistema
    // (§5.9, §10 item 6): só o autor e o Super Admin. É a regra de posse da
    // edição, e responde `NAO_E_AUTOR` como ela.
    this.politica.garantirPodeEditar(comunicado, usuario);
    this.garantirDisponivel(comunicado);

    const todos = await this.montarParticipantes(comunicado);

    return {
      comunicado,
      participantes: ordenarParticipantes(
        filtrarParticipantes(todos, filtros),
        filtros,
      ),
    };
  }

  private async carregar(id: string): Promise<ComunicadoDoRelatorio> {
    const comunicado = await this.prisma.comunicado.findFirst({
      where: { id, deletadoEm: null },
      select: {
        id: true,
        titulo: true,
        autorId: true,
        status: true,
        nivel: true,
        anoLetivo: true,
        inicioExibicao: true,
        fimExibicao: true,
        segmentos: { select: { cursoId: true, serie: true, turno: true } },
      },
    });

    if (comunicado === null) {
      throw new ComunicadoNaoEncontrado();
    }

    return comunicado;
  }

  private garantirDisponivel(comunicado: ComunicadoDoRelatorio): void {
    if (!STATUS_COM_RELATORIO.includes(comunicado.status)) {
      throw new RelatorioIndisponivel(undefined, { status: comunicado.status });
    }
  }

  /**
   * O universo do relatório (§5.9.1): o público atual, mais quem saiu dele e
   * deixou leitura, marcação ou dispensa.
   */
  private async montarParticipantes(
    comunicado: ComunicadoDoRelatorio,
  ): Promise<Participante[]> {
    const [matriculas, itens] = await Promise.all([
      this.prisma.perfilAluno.findMany({
        where: this.segmentacao.filtroDeMatriculas(
          comunicado.segmentos,
          comunicado.anoLetivo,
        ),
        select: { ...SELECAO_DA_TURMA, usuario: { select: SELECAO_DO_ALUNO } },
      }),
      this.prisma.itemAgenda.findMany({
        where: { comunicadoId: comunicado.id },
        select: {
          alunoId: true,
          status: true,
          marcadoEm: true,
          lidoEm: true,
          dispensadoEm: true,
          justificativa: true,
        },
      }),
    ]);

    const itemDe = new Map(itens.map((item) => [item.alunoId, item]));
    const noPublico = new Set(matriculas.map((m) => m.usuario.id));

    const doPublico = matriculas.map((matricula) =>
      this.participante(
        comunicado.nivel,
        matricula.usuario,
        matricula,
        itemDe.get(matricula.usuario.id) ?? null,
        true,
      ),
    );

    const idsQueSairam = itens
      .filter((item) => !noPublico.has(item.alunoId) && temInteracao(item))
      .map((item) => item.alunoId);

    if (idsQueSairam.length === 0) {
      return doPublico;
    }

    const quemSaiu = await this.prisma.usuario.findMany({
      where: { id: { in: idsQueSairam } },
      select: {
        ...SELECAO_DO_ALUNO,
        // A turma é a do ano do comunicado: a de quem foi transferido já é a
        // nova; a de quem foi desativado continua a mesma.
        perfisAluno: {
          where: { anoLetivo: comunicado.anoLetivo },
          select: SELECAO_DA_TURMA,
        },
      },
    });

    const foraDoPublico = quemSaiu.map(({ perfisAluno, ...aluno }) =>
      this.participante(
        comunicado.nivel,
        aluno,
        perfisAluno[0] ?? null,
        itemDe.get(aluno.id) ?? null,
        false,
      ),
    );

    return [...doPublico, ...foraDoPublico];
  }

  private participante(
    nivel: NivelObrig,
    aluno: AlunoDoBanco,
    turma: TurmaDoBanco | null,
    item: RegistroDoAluno | null,
    noPublicoAtual: boolean,
  ): Participante {
    const status = statusDoParticipante(nivel, item);
    const dispensado = status === 'DISPENSADO';

    return {
      aluno: {
        id: aluno.id,
        nome: aluno.nome,
        matricula: aluno.matricula,
        ativo: aluno.ativo,
      },
      turma: turma === null ? null : this.turma(turma),
      status,
      justificativa: dispensado ? (item?.justificativa ?? null) : null,
      dispensadoEm: dispensado ? (item?.dispensadoEm ?? null) : null,
      marcadoEm: item?.marcadoEm ?? null,
      lidoEm: item?.lidoEm ?? null,
      noPublicoAtual,
    };
  }

  private turma(turma: TurmaDoBanco): TurmaDoParticipante {
    return {
      codigo: codigoDaTurma(turma.curso.sigla, turma.serie, turma.turno),
      cursoId: turma.cursoId,
      curso: turma.curso,
      serie: turma.serie,
      turno: turma.turno,
    };
  }

  /** Só os filtros que vieram; o JSON do log não carrega `undefined`. */
  private filtrosParaLog(filtros: FiltrosDeParticipantesDto): Prisma.InputJsonObject {
    const usados: Record<string, string | boolean> = {};

    if (filtros.status !== undefined) usados.status = filtros.status;
    if (filtros.lido !== undefined) usados.lido = filtros.lido;
    if (filtros.cursoId !== undefined) usados.cursoId = filtros.cursoId;
    if (filtros.serie !== undefined) usados.serie = filtros.serie;
    if (filtros.turno !== undefined) usados.turno = filtros.turno;
    if (filtros.busca !== undefined && filtros.busca.length > 0) {
      usados.busca = filtros.busca;
    }

    return usados;
  }
}
