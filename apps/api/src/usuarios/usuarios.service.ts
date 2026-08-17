import { Injectable } from '@nestjs/common';
import { Papel, Prisma } from '@prisma/client';

import {
  AtualizarCredenciaisDto,
  AtualizarStatusDto,
  AtualizarUsuarioDto,
  CriarUsuarioDto,
} from './dto/usuario.dto';
import { ListarUsuariosDto } from './dto/listar-usuarios.dto';
import {
  EntregaPendenteDaFila,
  ItemDeAgendaAuditado,
  UsuarioDetalhado,
  UsuarioResumido,
} from './tipos';
import { PaginacaoDto } from '../comum/paginacao/paginacao.dto';
import { AuthService } from '../auth/auth.service';
import { SenhaService } from '../auth/senha.service';
import {
  CursoNaoEncontrado,
  EmailEmUso,
  MatriculaEmUso,
  UsuarioNaoEncontrado,
} from '../comum/erros/erros-adicionais';
import { paginar, RespostaPaginada } from '../comum/paginacao/resposta-paginada';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';

/** Domínio reservado pela RFC 2606: garantidamente não roteável. */
const DOMINIO_DE_EXCLUIDO = 'removido.invalid';

const CAMPOS_DO_USUARIO = {
  id: true,
  nome: true,
  email: true,
  papel: true,
  ativo: true,
  precisaTrocarSenha: true,
  ultimoLoginEm: true,
  criadoEm: true,
  atualizadoEm: true,
} satisfies Prisma.UsuarioSelect;

const PERFIL_COM_CURSO = {
  select: {
    id: true,
    matricula: true,
    anoLetivo: true,
    serie: true,
    turno: true,
    curso: { select: { id: true, nome: true, sigla: true } },
  },
  orderBy: { anoLetivo: Prisma.SortOrder.desc },
} as const;

@Injectable()
export class UsuariosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly senhas: SenhaService,
    private readonly auth: AuthService,
    private readonly relogio: RelogioService,
  ) {}

  /** `GET /usuarios` — filtros da §5.2, paginação da §4. */
  async listar(
    filtros: ListarUsuariosDto,
  ): Promise<RespostaPaginada<UsuarioResumido>> {
    const where = this.montarFiltro(filtros);

    const [registros, total] = await this.prisma.$transaction([
      this.prisma.usuario.findMany({
        where,
        select: {
          ...CAMPOS_DO_USUARIO,
          // Só a matrícula mais recente: a lista não precisa do histórico.
          perfisAluno: { ...PERFIL_COM_CURSO, take: 1 },
        },
        orderBy: { [filtros.ordenarPor]: filtros.ordem },
        skip: filtros.pular,
        take: filtros.limite,
      }),
      this.prisma.usuario.count({ where }),
    ]);

    const dados: UsuarioResumido[] = registros.map(
      ({ perfisAluno, ...usuario }) => ({
        ...usuario,
        perfilAluno: perfisAluno[0] ?? null,
      }),
    );

    return paginar(dados, total, filtros.page, filtros.limite);
  }

  /** `GET /usuarios/:id` — detalhe com o histórico completo de matrículas. */
  async buscar(id: string): Promise<UsuarioDetalhado> {
    const usuario = await this.prisma.usuario.findFirst({
      where: { id, deletadoEm: null },
      select: { ...CAMPOS_DO_USUARIO, perfisAluno: PERFIL_COM_CURSO },
    });

    if (usuario === null) {
      throw new UsuarioNaoEncontrado();
    }

    return usuario;
  }

  /**
   * `POST /usuarios` — cria a conta com senha provisória.
   * A senha volta na resposta porque o Super Admin precisa entregá-la; a
   * entrega automática depende do provedor de e-mail ainda não escolhido.
   */
  async criar(
    dto: CriarUsuarioDto,
  ): Promise<{ usuario: UsuarioDetalhado; senhaProvisoria: string }> {
    await this.garantirEmailLivre(dto.email);

    if (dto.papel === Papel.ALUNO) {
      await this.garantirCursoExiste(this.exigir(dto.cursoId, 'cursoId'));
      await this.garantirMatriculaLivre(
        this.exigir(dto.matricula, 'matricula'),
        this.exigir(dto.anoLetivo, 'anoLetivo'),
      );
    }

    const senhaProvisoria = this.senhas.gerarSenhaProvisoria();
    const senhaHash = await this.senhas.gerarHash(senhaProvisoria);

    const criado = await this.prisma.usuario.create({
      data: {
        nome: dto.nome,
        email: dto.email,
        senhaHash,
        papel: dto.papel,
        precisaTrocarSenha: true,
        perfisAluno:
          dto.papel === Papel.ALUNO
            ? {
                create: {
                  matricula: this.exigir(dto.matricula, 'matricula'),
                  anoLetivo: this.exigir(dto.anoLetivo, 'anoLetivo'),
                  cursoId: this.exigir(dto.cursoId, 'cursoId'),
                  serie: this.exigir(dto.serie, 'serie'),
                  turno: this.exigir(dto.turno, 'turno'),
                },
              }
            : undefined,
      },
      select: { ...CAMPOS_DO_USUARIO, perfisAluno: PERFIL_COM_CURSO },
    });

    return { usuario: criado, senhaProvisoria };
  }

  /** `PATCH /usuarios/:id` — nome no usuário, o resto na matrícula mais recente. */
  async atualizar(
    id: string,
    dto: AtualizarUsuarioDto,
  ): Promise<UsuarioDetalhado> {
    const atual = await this.buscar(id);
    const perfil = atual.perfisAluno[0];

    const mexeNaMatricula =
      dto.cursoId !== undefined ||
      dto.serie !== undefined ||
      dto.turno !== undefined;

    if (mexeNaMatricula && perfil === undefined) {
      throw new UsuarioNaoEncontrado(
        'Curso, série e turno só se aplicam a usuários com matrícula de aluno.',
      );
    }

    if (dto.cursoId !== undefined) {
      await this.garantirCursoExiste(dto.cursoId);
    }

    await this.prisma.$transaction(async (tx) => {
      if (dto.nome !== undefined) {
        await tx.usuario.update({ where: { id }, data: { nome: dto.nome } });
      }

      if (mexeNaMatricula && perfil !== undefined) {
        await tx.perfilAluno.update({
          where: { id: perfil.id },
          data: {
            cursoId: dto.cursoId,
            serie: dto.serie,
            turno: dto.turno,
          },
        });
      }
    });

    return this.buscar(id);
  }

  /** `PATCH /usuarios/:id/credenciais` — troca o login e invalida as sessões. */
  async atualizarCredenciais(
    id: string,
    dto: AtualizarCredenciaisDto,
  ): Promise<{ usuario: UsuarioDetalhado; sessoesEncerradas: number }> {
    await this.buscar(id);
    await this.garantirEmailLivre(dto.email, id);

    await this.prisma.usuario.update({
      where: { id },
      data: { email: dto.email },
    });

    const sessoesEncerradas = await this.auth.revogarSessoesDe(id);

    return { usuario: await this.buscar(id), sessoesEncerradas };
  }

  /**
   * `POST /usuarios/:id/resetar-senha` (§5.2).
   *
   * É também a forma de resolver a fila de entrega: o Super Admin lê a senha na
   * resposta e entrega em mãos, então as pendências abertas dessa pessoa são
   * dadas por cumpridas.
   */
  async resetarSenha(
    id: string,
    superAdminId?: string,
  ): Promise<{ senhaProvisoria: string }> {
    await this.buscar(id);

    const senhaProvisoria = this.senhas.gerarSenhaProvisoria();
    const senhaHash = await this.senhas.gerarHash(senhaProvisoria);

    await this.prisma.$transaction([
      this.prisma.usuario.update({
        where: { id },
        data: { senhaHash, precisaTrocarSenha: true },
      }),
      this.prisma.entregaPendente.updateMany({
        where: { usuarioId: id, entregueEm: null },
        data: {
          entregueEm: this.relogio.agora(),
          entreguePorId: superAdminId ?? null,
        },
      }),
    ]);

    // Quem estava logado com a senha antiga cai.
    await this.auth.revogarSessoesDe(id);

    return { senhaProvisoria };
  }

  /** Fila de credenciais que o Super Admin precisa entregar em mãos. */
  async listarEntregasPendentes(
    paginacao: PaginacaoDto,
  ): Promise<RespostaPaginada<EntregaPendenteDaFila>> {
    const where = { entregueEm: null, usuario: { deletadoEm: null } };

    const [dados, total] = await this.prisma.$transaction([
      this.prisma.entregaPendente.findMany({
        where,
        select: {
          id: true,
          tipo: true,
          criadoEm: true,
          usuario: {
            select: { id: true, nome: true, email: true, papel: true },
          },
        },
        orderBy: { criadoEm: paginacao.ordem },
        skip: paginacao.pular,
        take: paginacao.limite,
      }),
      this.prisma.entregaPendente.count({ where }),
    ]);

    return paginar(dados, total, paginacao.page, paginacao.limite);
  }

  /** Marca como entregue sem gerar senha nova, para quem já resolveu por fora. */
  async concluirEntrega(id: string, superAdminId: string): Promise<void> {
    const { count } = await this.prisma.entregaPendente.updateMany({
      where: { id, entregueEm: null },
      data: { entregueEm: this.relogio.agora(), entreguePorId: superAdminId },
    });

    if (count === 0) {
      throw new UsuarioNaoEncontrado(
        'Pendência de entrega não encontrada ou já concluída.',
      );
    }
  }

  /** `PATCH /usuarios/:id/status`. Desativar derruba as sessões abertas. */
  async atualizarStatus(
    id: string,
    dto: AtualizarStatusDto,
  ): Promise<UsuarioDetalhado> {
    await this.buscar(id);

    await this.prisma.usuario.update({
      where: { id },
      data: { ativo: dto.ativo },
    });

    if (!dto.ativo) {
      await this.auth.revogarSessoesDe(id);
    }

    return this.buscar(id);
  }

  /**
   * `DELETE /usuarios/:id` — soft delete.
   *
   * Anonimiza o e-mail (§5.2) e desativa a conta, preservando os itens de
   * agenda para auditoria. A matrícula é mantida de propósito: apagá-la
   * quebraria o histórico de quem participou de cada comunicado.
   */
  async excluir(id: string): Promise<void> {
    await this.buscar(id);

    const agora = this.relogio.agora();

    await this.prisma.usuario.update({
      where: { id },
      data: {
        deletadoEm: agora,
        ativo: false,
        email: `excluido-${id}@${DOMINIO_DE_EXCLUIDO}`,
      },
    });

    await this.auth.revogarSessoesDe(id);
  }

  /**
   * `GET /usuarios/:id/agenda` — leitura de auditoria (§5.2).
   *
   * Devolve os itens crus, com o comunicado embutido. A serialização definitiva
   * da agenda é do módulo `agenda` (tarefa 6) e as duas devem convergir; até o
   * fan-out existir (tarefa 5), esta rota responde vazio para todo mundo.
   */
  async agendaDe(
    id: string,
    paginacao: PaginacaoDto,
  ): Promise<RespostaPaginada<ItemDeAgendaAuditado>> {
    await this.buscar(id);

    const where = { alunoId: id };

    const [dados, total] = await this.prisma.$transaction([
      this.prisma.itemAgenda.findMany({
        where,
        select: {
          id: true,
          status: true,
          automatico: true,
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
        },
        orderBy: { criadoEm: paginacao.ordem },
        skip: paginacao.pular,
        take: paginacao.limite,
      }),
      this.prisma.itemAgenda.count({ where }),
    ]);

    return paginar(dados, total, paginacao.page, paginacao.limite);
  }

  private montarFiltro(filtros: ListarUsuariosDto): Prisma.UsuarioWhereInput {
    const perfil: Prisma.PerfilAlunoWhereInput = {};

    if (filtros.cursoId !== undefined) perfil.cursoId = filtros.cursoId;
    if (filtros.serie !== undefined) perfil.serie = filtros.serie;
    if (filtros.turno !== undefined) perfil.turno = filtros.turno;

    const where: Prisma.UsuarioWhereInput = { deletadoEm: null };

    if (filtros.papel !== undefined) where.papel = filtros.papel;
    if (filtros.ativo !== undefined) where.ativo = filtros.ativo;

    if (Object.keys(perfil).length > 0) {
      where.perfisAluno = { some: perfil };
    }

    if (filtros.busca !== undefined && filtros.busca.length > 0) {
      const contem = { contains: filtros.busca, mode: Prisma.QueryMode.insensitive };
      where.OR = [
        { nome: contem },
        { email: contem },
        { perfisAluno: { some: { matricula: contem } } },
      ];
    }

    return where;
  }

  private async garantirEmailLivre(email: string, exceto?: string): Promise<void> {
    const existente = await this.prisma.usuario.findFirst({
      where: { email, deletadoEm: null },
      select: { id: true },
    });

    if (existente !== null && existente.id !== exceto) {
      throw new EmailEmUso();
    }
  }

  private async garantirMatriculaLivre(
    matricula: string,
    anoLetivo: number,
  ): Promise<void> {
    const existente = await this.prisma.perfilAluno.findUnique({
      where: { matricula_anoLetivo: { matricula, anoLetivo } },
      select: { id: true },
    });

    if (existente !== null) {
      throw new MatriculaEmUso(
        `A matrícula ${matricula} já está em uso no ano letivo de ${anoLetivo}.`,
        { matricula, anoLetivo },
      );
    }
  }

  private async garantirCursoExiste(cursoId: string): Promise<void> {
    const curso = await this.prisma.curso.findUnique({
      where: { id: cursoId },
      select: { id: true },
    });

    if (curso === null) {
      throw new CursoNaoEncontrado();
    }
  }

  /** O `ValidateIf` do DTO já garantiu presença; isto fecha o tipo. */
  private exigir<T>(valor: T | undefined, campo: string): T {
    if (valor === undefined) {
      throw new UsuarioNaoEncontrado(`Campo obrigatório ausente: ${campo}.`);
    }

    return valor;
  }
}
