import { Injectable } from '@nestjs/common';
import { NivelObrig, Papel, Prisma, StatusComunicado } from '@prisma/client';

import { ComunicadoPolicyService } from './comunicado-policy.service';
import { ComunicadoStateService } from './comunicado-state.service';
import {
  AtualizarComunicadoDto,
  CriarComunicadoDto,
} from './dto/comunicado.dto';
import { ListarComunicadosDto } from './dto/listar-comunicados.dto';
import { SegmentoDto } from './dto/segmento.dto';
import { SegmentacaoService, Segmento } from './segmentacao.service';
import { ComunicadoDetalhado, ComunicadoResumido } from './tipos';
import { AnosLetivosService } from '../anos-letivos/anos-letivos.service';
import type { UsuarioAutenticado } from '../auth/tipos';
import {
  AnexoInvalido,
  ComunicadoNaoEncontrado,
} from '../comum/erros/erros-adicionais';
import {
  JanelaInvalida,
  SegmentoVazio,
} from '../comum/erros/erros-de-dominio';
import { paginar, RespostaPaginada } from '../comum/paginacao/resposta-paginada';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';

const SELECAO_DE_SEGMENTOS = {
  select: {
    id: true,
    cursoId: true,
    serie: true,
    turno: true,
    curso: { select: { id: true, nome: true, sigla: true } },
  },
} as const;

const AUTOR = { select: { id: true, nome: true, email: true } } as const;

const CAMPOS_BASE = {
  id: true,
  titulo: true,
  nivel: true,
  status: true,
  anoLetivo: true,
  inicioExibicao: true,
  fimExibicao: true,
  inicioEvento: true,
  fimEvento: true,
  local: true,
  publicadoEm: true,
  criadoEm: true,
  atualizadoEm: true,
} satisfies Prisma.ComunicadoSelect;

@Injectable()
export class ComunicadosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly segmentacao: SegmentacaoService,
    private readonly estados: ComunicadoStateService,
    private readonly politica: ComunicadoPolicyService,
    private readonly anosLetivos: AnosLetivosService,
    private readonly relogio: RelogioService,
  ) {}

  /** `GET /comunicados` — escopo por papel (§5.4). */
  async listar(
    filtros: ListarComunicadosDto,
    usuario: UsuarioAutenticado,
  ): Promise<RespostaPaginada<ComunicadoResumido>> {
    const where = await this.montarFiltro(filtros, usuario);

    const [registros, total] = await this.prisma.$transaction([
      this.prisma.comunicado.findMany({
        where,
        select: {
          ...CAMPOS_BASE,
          autor: AUTOR,
          segmentos: SELECAO_DE_SEGMENTOS,
          _count: { select: { anexos: true } },
        },
        orderBy: { [filtros.ordenarPor]: filtros.ordem },
        skip: filtros.pular,
        take: filtros.limite,
      }),
      this.prisma.comunicado.count({ where }),
    ]);

    const dados: ComunicadoResumido[] = registros.map(
      ({ _count, ...comunicado }) => ({
        ...comunicado,
        totalDeAnexos: _count.anexos,
      }),
    );

    return paginar(dados, total, filtros.page, filtros.limite);
  }

  async buscar(
    id: string,
    usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    const comunicado = await this.prisma.comunicado.findFirst({
      where: { id, deletadoEm: null },
      select: {
        ...CAMPOS_BASE,
        corpo: true,
        autorId: true,
        autor: AUTOR,
        segmentos: SELECAO_DE_SEGMENTOS,
        anexos: {
          select: {
            id: true,
            url: true,
            nomeArquivo: true,
            mimeType: true,
            tamanhoBytes: true,
            ordem: true,
          },
          orderBy: { ordem: 'asc' },
        },
      },
    });

    if (comunicado === null) {
      throw new ComunicadoNaoEncontrado();
    }

    await this.politica.garantirPodeVer(comunicado, usuario);

    const { autorId: _autorId, ...resposta } = comunicado;
    return resposta;
  }

  /** `POST /comunicados` — nasce em RASCUNHO (§5.4). */
  async criar(
    dto: CriarComunicadoDto,
    usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    const anoLetivo = await this.anosLetivos.anoCorrente();
    const segmentos = this.paraSegmentos(dto.segmentos);

    this.validarJanelas(dto);
    await this.validarAlcance(segmentos, anoLetivo);
    await this.validarAnexos(dto.anexosIds);

    const criado = await this.prisma.comunicado.create({
      data: {
        titulo: dto.titulo,
        corpo: dto.corpo,
        autorId: usuario.id,
        nivel: dto.nivel,
        status: StatusComunicado.RASCUNHO,
        anoLetivo,
        inicioExibicao: dto.inicioExibicao,
        fimExibicao: dto.fimExibicao,
        inicioEvento: dto.inicioEvento,
        fimEvento: dto.fimEvento,
        local: dto.local,
        segmentos: { create: segmentos },
        anexos:
          dto.anexosIds.length > 0
            ? { connect: dto.anexosIds.map((anexoId) => ({ id: anexoId })) }
            : undefined,
      },
      select: { id: true },
    });

    return this.buscar(criado.id, usuario);
  }

  /**
   * `PATCH /comunicados/:id`.
   *
   * Editável em RASCUNHO, REJEITADO e PUBLICADO (§5.4). Em AUTORIZADO o PATCH é
   * aceito e devolve o comunicado para RASCUNHO, invalidando a autorização
   * (§5.6) — é o que impede aprovar um texto e publicar outro.
   */
  async atualizar(
    id: string,
    dto: AtualizarComunicadoDto,
    usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    const atual = await this.carregarParaEscrita(id);

    this.politica.garantirPodeEditar(atual, usuario);
    this.estados.garantirEditavel(atual.status);

    const janelas = {
      nivel: dto.nivel ?? atual.nivel,
      inicioExibicao: dto.inicioExibicao ?? atual.inicioExibicao,
      fimExibicao: dto.fimExibicao ?? atual.fimExibicao,
      inicioEvento:
        dto.inicioEvento === undefined ? atual.inicioEvento : dto.inicioEvento,
      fimEvento: dto.fimEvento === undefined ? atual.fimEvento : dto.fimEvento,
    };
    this.validarJanelas(janelas);

    const segmentos =
      dto.segmentos === undefined ? null : this.paraSegmentos(dto.segmentos);

    if (segmentos !== null) {
      await this.validarAlcance(segmentos, atual.anoLetivo);
    }

    if (dto.anexosIds !== undefined) {
      await this.validarAnexos(dto.anexosIds, id);
    }

    await this.prisma.$transaction(async (tx) => {
      if (segmentos !== null) {
        // Segmentação é substituição completa, não merge.
        await tx.segmentoAlvo.deleteMany({ where: { comunicadoId: id } });
        await tx.segmentoAlvo.createMany({
          data: segmentos.map((segmento) => ({ ...segmento, comunicadoId: id })),
        });
      }

      await tx.comunicado.update({
        where: { id },
        data: {
          titulo: dto.titulo,
          corpo: dto.corpo,
          nivel: dto.nivel,
          inicioExibicao: dto.inicioExibicao,
          fimExibicao: dto.fimExibicao,
          inicioEvento: dto.inicioEvento,
          fimEvento: dto.fimEvento,
          local: dto.local,
          status: this.estados.statusDepoisDeEditar(atual.status),
          ...(dto.anexosIds === undefined
            ? {}
            : { anexos: { set: dto.anexosIds.map((a) => ({ id: a })) } }),
        },
      });
    });

    return this.buscar(id, usuario);
  }

  /**
   * `DELETE /comunicados/:id` — soft delete.
   *
   * A §5.4 manda também remover itens de agenda e resolver conflitos abertos
   * quando o comunicado estava publicado. Agenda é a tarefa 5 e conflitos a 7;
   * até lá, isto só marca `deletadoEm`.
   */
  async excluir(id: string, usuario: UsuarioAutenticado): Promise<void> {
    const atual = await this.carregarParaEscrita(id);

    this.politica.garantirPodeEditar(atual, usuario);

    await this.prisma.comunicado.update({
      where: { id },
      data: { deletadoEm: this.relogio.agora() },
    });
  }

  /** `POST /comunicados/:id/duplicar` — novo rascunho a partir de um existente. */
  async duplicar(
    id: string,
    usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    const original = await this.prisma.comunicado.findFirst({
      where: { id, deletadoEm: null },
      select: {
        titulo: true,
        corpo: true,
        nivel: true,
        inicioExibicao: true,
        fimExibicao: true,
        inicioEvento: true,
        fimEvento: true,
        local: true,
        segmentos: { select: { cursoId: true, serie: true, turno: true } },
      },
    });

    if (original === null) {
      throw new ComunicadoNaoEncontrado();
    }

    // A cópia é do usuário que duplicou, não do autor original, e sempre no ano
    // letivo corrente — duplicar um comunicado de 2026 em 2027 dá um de 2027.
    const anoLetivo = await this.anosLetivos.anoCorrente();

    const copia = await this.prisma.comunicado.create({
      data: {
        ...original,
        titulo: `${original.titulo} (cópia)`,
        autorId: usuario.id,
        status: StatusComunicado.RASCUNHO,
        anoLetivo,
        segmentos: { create: original.segmentos },
      },
      select: { id: true },
    });

    return this.buscar(copia.id, usuario);
  }

  private async carregarParaEscrita(id: string): Promise<{
    autorId: string;
    status: StatusComunicado;
    nivel: NivelObrig;
    anoLetivo: number;
    inicioExibicao: Date;
    fimExibicao: Date;
    inicioEvento: Date | null;
    fimEvento: Date | null;
    segmentos: Segmento[];
  }> {
    const comunicado = await this.prisma.comunicado.findFirst({
      where: { id, deletadoEm: null },
      select: {
        autorId: true,
        status: true,
        nivel: true,
        anoLetivo: true,
        inicioExibicao: true,
        fimExibicao: true,
        inicioEvento: true,
        fimEvento: true,
        segmentos: { select: { cursoId: true, serie: true, turno: true } },
      },
    });

    if (comunicado === null) {
      throw new ComunicadoNaoEncontrado();
    }

    return comunicado;
  }

  /** As validações 1 a 4 da §5.4.1. */
  private validarJanelas(dados: {
    nivel: NivelObrig;
    inicioExibicao: Date;
    fimExibicao: Date;
    inicioEvento: Date | null;
    fimEvento: Date | null;
  }): void {
    if (dados.fimExibicao <= dados.inicioExibicao) {
      throw new JanelaInvalida(
        'O fim da exibição precisa ser depois do início.',
        { campo: 'fimExibicao' },
      );
    }

    if (dados.nivel === NivelObrig.OBRIGATORIO && dados.inicioEvento === null) {
      throw new JanelaInvalida(
        'Comunicado obrigatório precisa ter data de evento.',
        { campo: 'inicioEvento' },
      );
    }

    if (dados.inicioEvento === null) {
      if (dados.fimEvento !== null) {
        throw new JanelaInvalida(
          'Informe o início do evento antes do fim.',
          { campo: 'inicioEvento' },
        );
      }
      return;
    }

    if (dados.fimEvento === null || dados.fimEvento <= dados.inicioEvento) {
      throw new JanelaInvalida(
        'O fim do evento precisa ser depois do início.',
        { campo: 'fimEvento' },
      );
    }

    // Validação 3: evento contido na janela de exibição. Sem isso o aluno tem
    // algo na agenda que não consegue abrir.
    if (
      dados.inicioEvento < dados.inicioExibicao ||
      dados.fimEvento > dados.fimExibicao
    ) {
      throw new JanelaInvalida(
        'O evento precisa acontecer dentro da janela de exibição.',
        {
          exibicao: { de: dados.inicioExibicao, ate: dados.fimExibicao },
          evento: { de: dados.inicioEvento, ate: dados.fimEvento },
        },
      );
    }
  }

  /** Validação 5 da §5.4.1: a segmentação precisa atingir alguém. */
  private async validarAlcance(
    segmentos: Segmento[],
    anoLetivo: number,
  ): Promise<void> {
    const alcance = await this.segmentacao.contarAlcance(segmentos, anoLetivo);

    if (alcance === 0) {
      throw new SegmentoVazio(
        `A segmentação escolhida não atinge nenhum aluno matriculado em ${String(anoLetivo)}.`,
        { anoLetivo },
      );
    }
  }

  /** Anexo precisa existir e não estar preso a outro comunicado. */
  private async validarAnexos(
    anexosIds: string[],
    comunicadoId?: string,
  ): Promise<void> {
    if (anexosIds.length === 0) {
      return;
    }

    const anexos = await this.prisma.anexo.findMany({
      where: { id: { in: anexosIds } },
      select: { id: true, comunicadoId: true },
    });

    const encontrados = new Set(anexos.map((anexo) => anexo.id));
    const faltando = anexosIds.filter((id) => !encontrados.has(id));

    if (faltando.length > 0) {
      throw new AnexoInvalido('Anexo inexistente.', { anexosIds: faltando });
    }

    const deOutro = anexos.filter(
      (anexo) =>
        anexo.comunicadoId !== null && anexo.comunicadoId !== comunicadoId,
    );

    if (deOutro.length > 0) {
      throw new AnexoInvalido('Anexo já vinculado a outro comunicado.', {
        anexosIds: deOutro.map((anexo) => anexo.id),
      });
    }
  }

  private paraSegmentos(dtos: SegmentoDto[]): Segmento[] {
    return dtos.map((dto) => ({
      cursoId: dto.cursoId ?? null,
      serie: dto.serie ?? null,
      turno: dto.turno ?? null,
    }));
  }

  private async montarFiltro(
    filtros: ListarComunicadosDto,
    usuario: UsuarioAutenticado,
  ): Promise<Prisma.ComunicadoWhereInput> {
    const where: Prisma.ComunicadoWhereInput = { deletadoEm: null };

    if (filtros.status !== undefined) where.status = filtros.status;
    if (filtros.nivel !== undefined) where.nivel = filtros.nivel;
    if (filtros.autorId !== undefined) where.autorId = filtros.autorId;
    if (filtros.anoLetivo !== undefined) where.anoLetivo = filtros.anoLetivo;

    if (filtros.busca !== undefined && filtros.busca.length > 0) {
      const contem = {
        contains: filtros.busca,
        mode: Prisma.QueryMode.insensitive,
      };
      where.OR = [{ titulo: contem }, { corpo: contem }];
    }

    // Sobreposição com [de, ate], sobre a janela de exibição.
    if (filtros.ate !== undefined) where.inicioExibicao = { lte: filtros.ate };
    if (filtros.de !== undefined) where.fimExibicao = { gte: filtros.de };

    const porSegmento = this.filtroDeSegmento(filtros);
    if (porSegmento !== null) {
      where.segmentos = { some: porSegmento };
    }

    if (usuario.papel === Papel.ALUNO) {
      return this.restringirParaAluno(where, usuario.id);
    }

    return where;
  }

  /**
   * Filtros de curso, série e turno sobre a segmentação do comunicado.
   * `null` no segmento significa "todos", então ele também casa com o filtro.
   */
  private filtroDeSegmento(
    filtros: ListarComunicadosDto,
  ): Prisma.SegmentoAlvoWhereInput | null {
    const clausulas: Prisma.SegmentoAlvoWhereInput[] = [];

    if (filtros.cursoId !== undefined) {
      clausulas.push({ OR: [{ cursoId: null }, { cursoId: filtros.cursoId }] });
    }
    if (filtros.serie !== undefined) {
      clausulas.push({ OR: [{ serie: null }, { serie: filtros.serie }] });
    }
    if (filtros.turno !== undefined) {
      clausulas.push({ OR: [{ turno: null }, { turno: filtros.turno }] });
    }

    return clausulas.length === 0 ? null : { AND: clausulas };
  }

  /**
   * Aluno vê só `PUBLICADO`, dentro da janela de exibição e do seu segmento.
   * Sem matrícula no ano corrente, não vê nada — é o caso do formando.
   */
  private async restringirParaAluno(
    where: Prisma.ComunicadoWhereInput,
    alunoId: string,
  ): Promise<Prisma.ComunicadoWhereInput> {
    const anoLetivo = await this.anosLetivos.anoCorrente();
    const agora = this.relogio.agora();

    const matricula = await this.prisma.perfilAluno.findUnique({
      where: { usuarioId_anoLetivo: { usuarioId: alunoId, anoLetivo } },
      select: { cursoId: true, serie: true, turno: true },
    });

    if (matricula === null) {
      // `id: null` é impossível: garante conjunto vazio sem inventar sentinela.
      return { ...where, id: undefined, AND: [{ id: { in: [] } }] };
    }

    return {
      ...where,
      status: StatusComunicado.PUBLICADO,
      anoLetivo,
      inicioExibicao: { lte: agora },
      fimExibicao: { gte: agora },
      segmentos: {
        some: {
          AND: [
            { OR: [{ cursoId: null }, { cursoId: matricula.cursoId }] },
            { OR: [{ serie: null }, { serie: matricula.serie }] },
            { OR: [{ turno: null }, { turno: matricula.turno }] },
          ],
        },
      },
    };
  }
}
