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
import { FanOutService } from '../agenda/fan-out.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { AuthService } from '../auth/auth.service';
import { SenhaService } from '../auth/senha.service';
import {
  CredencialIncompativel,
  CursoInativo,
  CursoNaoEncontrado,
  EmailEmUso,
  MatriculaEmUso,
  OperacaoNaPropriaConta,
  UsuarioNaoEncontrado,
} from '../comum/erros/erros-de-dominio';
import { paginar, RespostaPaginada } from '../comum/paginacao/resposta-paginada';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';

/** Domínio reservado pela RFC 2606: garantidamente não roteável. */
const DOMINIO_DE_EXCLUIDO = 'removido.invalid';

const CAMPOS_DO_USUARIO = {
  id: true,
  nome: true,
  email: true,
  matricula: true,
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
    private readonly fanOut: FanOutService,
    private readonly auditoria: AuditoriaService,
    private readonly relogio: RelogioService,
  ) {}

  /** O que identifica a conta no log de auditoria. Nunca senha nem hash. */
  private retratoDe(usuario: {
    nome: string;
    email: string | null;
    matricula: string | null;
    papel: Papel;
  }): Prisma.InputJsonObject {
    return {
      nome: usuario.nome,
      email: usuario.email,
      matricula: usuario.matricula,
      papel: usuario.papel,
    };
  }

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
   * A senha volta na resposta porque o Super Admin precisa entregá-la em mãos:
   * não há provedor de envio (§10, item 3).
   */
  async criar(
    dto: CriarUsuarioDto,
    atorId: string,
  ): Promise<{ usuario: UsuarioDetalhado; senhaProvisoria: string }> {
    if (dto.email !== undefined) {
      await this.garantirEmailLivre(dto.email);
    }

    if (dto.papel === Papel.ALUNO) {
      await this.garantirCursoAceitaMatricula(this.exigir(dto.cursoId, 'cursoId'));
      await this.garantirMatriculaLivre(this.exigir(dto.matricula, 'matricula'));
    }

    const senhaProvisoria = this.senhas.gerarSenhaProvisoria();
    const senhaHash = await this.senhas.gerarHash(senhaProvisoria);

    const criado = await this.prisma.$transaction(async (tx) => {
      const novo = await tx.usuario.create({
        data: {
          nome: dto.nome,
          email: dto.email ?? null,
          matricula: dto.papel === Papel.ALUNO ? dto.matricula : null,
          senhaHash,
          papel: dto.papel,
          precisaTrocarSenha: true,
          perfisAluno:
            dto.papel === Papel.ALUNO
              ? {
                  create: {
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

      await this.auditoria.registrar(
        {
          acao: 'USUARIO_CRIADO',
          entidade: 'Usuario',
          entidadeId: novo.id,
          atorId,
          depois: this.retratoDe(novo),
        },
        tx,
      );

      return novo;
    });

    if (dto.papel === Papel.ALUNO) {
      // Hook do aluno novo (§2.4): quem entra depois da publicação recebe os
      // obrigatórios que ainda estão vigentes.
      await this.fanOut.replicarObrigatoriosVigentes(
        criado.id,
        this.exigir(dto.anoLetivo, 'anoLetivo'),
      );
    }

    return { usuario: criado, senhaProvisoria };
  }

  /** `PATCH /usuarios/:id` — nome no usuário, o resto na matrícula mais recente. */
  async atualizar(
    id: string,
    dto: AtualizarUsuarioDto,
    atorId: string,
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

    // Transferir para um curso desativado é matrícula nova nele: recusado.
    // Manter o curso de agora (mudando só série ou turno) é permitido mesmo
    // que ele esteja desativado — o aluno segue até se formar.
    if (dto.cursoId !== undefined && dto.cursoId !== perfil?.curso.id) {
      await this.garantirCursoAceitaMatricula(dto.cursoId);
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

        // Turma nova é público-alvo novo: a agenda acompanha a transferência.
        // Roda dentro da transação, e com o mesmo `tx`, para enxergar a
        // matrícula recém-atualizada.
        await this.fanOut.ressincronizarAluno(id, perfil.anoLetivo, tx);
      }

      await this.auditoria.registrar(
        {
          acao: 'USUARIO_ATUALIZADO',
          entidade: 'Usuario',
          entidadeId: id,
          atorId,
          antes: {
            nome: atual.nome,
            cursoId: perfil?.curso.id ?? null,
            serie: perfil?.serie ?? null,
            turno: perfil?.turno ?? null,
          },
          depois: {
            nome: dto.nome ?? atual.nome,
            cursoId: dto.cursoId ?? perfil?.curso.id ?? null,
            serie: dto.serie ?? perfil?.serie ?? null,
            turno: dto.turno ?? perfil?.turno ?? null,
          },
        },
        tx,
      );
    });

    return this.buscar(id);
  }

  /** `PATCH /usuarios/:id/credenciais` — troca o login e invalida as sessões. */
  async atualizarCredenciais(
    id: string,
    dto: AtualizarCredenciaisDto,
    atorId: string,
  ): Promise<{ usuario: UsuarioDetalhado; sessoesEncerradas: number }> {
    const atual = await this.buscar(id);
    const ehAluno = atual.papel === Papel.ALUNO;

    if (dto.matricula !== undefined && !ehAluno) {
      throw new CredencialIncompativel(
        'Matrícula é o login do aluno: esta conta não é de aluno.',
        { campo: 'matricula' },
      );
    }

    if (dto.email === null && !ehAluno) {
      throw new CredencialIncompativel(
        'O e-mail é o login da gestão e não pode ser removido.',
        { campo: 'email' },
      );
    }

    if (typeof dto.email === 'string') {
      await this.garantirEmailLivre(dto.email, id);
    }

    // A matrícula é única na escola inteira e para sempre (§1). A antiga fica
    // livre: quem troca é a secretaria corrigindo digitação, e o número errado
    // nunca foi de ninguém. O log guarda os dois.
    if (dto.matricula !== undefined && dto.matricula !== atual.matricula) {
      await this.garantirMatriculaLivre(dto.matricula);
    }

    const novas = {
      ...(dto.email === undefined ? {} : { email: dto.email }),
      ...(dto.matricula === undefined ? {} : { matricula: dto.matricula }),
    };

    await this.prisma.$transaction(async (tx) => {
      await tx.usuario.update({ where: { id }, data: novas });

      await this.auditoria.registrar(
        {
          acao: 'USUARIO_CREDENCIAIS_ALTERADAS',
          entidade: 'Usuario',
          entidadeId: id,
          atorId,
          antes: { email: atual.email, matricula: atual.matricula },
          depois: {
            email: novas.email === undefined ? atual.email : novas.email,
            matricula: novas.matricula ?? atual.matricula,
          },
        },
        tx,
      );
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
    superAdminId: string,
  ): Promise<{ senhaProvisoria: string }> {
    await this.buscar(id);

    const senhaProvisoria = this.senhas.gerarSenhaProvisoria();
    const senhaHash = await this.senhas.gerarHash(senhaProvisoria);

    await this.prisma.$transaction(async (tx) => {
      await tx.usuario.update({
        where: { id },
        data: { senhaHash, precisaTrocarSenha: true },
      });

      await tx.entregaPendente.updateMany({
        where: { usuarioId: id, entregueEm: null },
        data: {
          entregueEm: this.relogio.agora(),
          entreguePorId: superAdminId,
        },
      });

      // Sem payload: o que mudou é a senha, e senha nunca vai para o log.
      await this.auditoria.registrar(
        {
          acao: 'USUARIO_SENHA_RESETADA',
          entidade: 'Usuario',
          entidadeId: id,
          atorId: superAdminId,
        },
        tx,
      );
    });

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
            select: {
              id: true,
              nome: true,
              email: true,
              matricula: true,
              papel: true,
            },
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

  /**
   * `PATCH /usuarios/:id/status`. Desativar derruba as sessões abertas.
   *
   * Ninguém desativa a própria conta: é o que impede o último Super Admin de
   * trancar o sistema (decidido em 24/11/2026). Reativar um aluno repõe a
   * agenda dele — os obrigatórios publicados enquanto ele estava fora.
   */
  async atualizarStatus(
    id: string,
    dto: AtualizarStatusDto,
    atorId: string,
  ): Promise<UsuarioDetalhado> {
    if (!dto.ativo && id === atorId) {
      throw new OperacaoNaPropriaConta('Você não pode desativar a própria conta.');
    }

    const atual = await this.buscar(id);
    const matriculaMaisRecente = atual.perfisAluno[0];
    const reativandoAluno =
      dto.ativo && !atual.ativo && matriculaMaisRecente !== undefined;

    await this.prisma.$transaction(async (tx) => {
      await tx.usuario.update({ where: { id }, data: { ativo: dto.ativo } });

      if (reativandoAluno) {
        // Mesmo caminho da transferência de turma: o aluno ganha os
        // obrigatórios vigentes da turma dele, e é avisado deles. Usa a
        // matrícula mais recente, como o `PATCH /usuarios/:id`; só o que
        // ainda está em exibição entra, então um ano antigo não traz nada.
        await this.fanOut.ressincronizarAluno(
          id,
          matriculaMaisRecente.anoLetivo,
          tx,
        );
      }

      await this.auditoria.registrar(
        {
          acao: 'USUARIO_STATUS_ALTERADO',
          entidade: 'Usuario',
          entidadeId: id,
          atorId,
          antes: { ativo: atual.ativo },
          depois: { ativo: dto.ativo },
        },
        tx,
      );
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
   * quebraria o histórico de quem participou de cada comunicado, e liberá-la
   * daria a outra pessoa o login de quem saiu.
   */
  async excluir(id: string, atorId: string): Promise<void> {
    if (id === atorId) {
      throw new OperacaoNaPropriaConta('Você não pode excluir a própria conta.');
    }

    const atual = await this.buscar(id);

    const agora = this.relogio.agora();

    await this.prisma.$transaction(async (tx) => {
      await tx.usuario.update({
        where: { id },
        data: {
          deletadoEm: agora,
          ativo: false,
          // Sem e-mail não há o que anonimizar: o aluno entra pela matrícula.
          email:
            atual.email === null
              ? null
              : `excluido-${id}@${DOMINIO_DE_EXCLUIDO}`,
        },
      });

      // O e-mail original fica no log: é o único lugar onde ele sobrevive à
      // anonimização, e só o Super Admin lê a auditoria (§7).
      await this.auditoria.registrar(
        {
          acao: 'USUARIO_EXCLUIDO',
          entidade: 'Usuario',
          entidadeId: id,
          atorId,
          antes: this.retratoDe(atual),
        },
        tx,
      );
    });

    await this.auth.revogarSessoesDe(id);
  }

  /**
   * `GET /usuarios/:id/agenda` — leitura de auditoria (§5.2).
   *
   * Devolve os itens crus, com o comunicado embutido. A serialização definitiva
   * da agenda é do módulo `agenda` (tarefa 6) e as duas devem convergir.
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
      where.OR = [{ nome: contem }, { email: contem }, { matricula: contem }];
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

  /**
   * A matrícula é única na escola inteira e para sempre, não por ano letivo:
   * ela identifica a pessoa e é o login do aluno. Inclui contas já excluídas —
   * reaproveitar o número de alguém daria a ele o login do antecessor.
   */
  private async garantirMatriculaLivre(matricula: string): Promise<void> {
    const existente = await this.prisma.usuario.findUnique({
      where: { matricula },
      select: { id: true },
    });

    if (existente !== null) {
      throw new MatriculaEmUso(
        `A matrícula ${matricula} já pertence a outra pessoa.`,
        { matricula },
      );
    }
  }

  /**
   * O curso existe e ainda aceita matrícula nova. Desativado, recusa: é o que
   * "desativar um curso" significa — parar de oferecê-lo (decidido em
   * 24/11/2026). Quem já está nele segue normalmente.
   */
  private async garantirCursoAceitaMatricula(cursoId: string): Promise<void> {
    const curso = await this.prisma.curso.findUnique({
      where: { id: cursoId },
      select: { id: true, sigla: true, ativo: true },
    });

    if (curso === null) {
      throw new CursoNaoEncontrado();
    }

    if (!curso.ativo) {
      throw new CursoInativo(
        `O curso ${curso.sigla} está desativado e não aceita matrícula nova.`,
        { cursoId },
      );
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
