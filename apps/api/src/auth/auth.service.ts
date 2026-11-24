import { Inject, Injectable, Logger } from '@nestjs/common';
import { Papel, Prisma, Usuario } from '@prisma/client';

import { ENTREGADOR_DE_CREDENCIAIS } from '../comum/entrega/entregador-de-credenciais';
import type { EntregadorDeCredenciais } from '../comum/entrega/entregador-de-credenciais';

import { EsqueciSenhaDto, RedefinirSenhaDto } from './dto/senha.dto';
import { LoginDto } from './dto/login.dto';
import { TrocarSenhaDto } from './dto/trocar-senha.dto';
import { permissoesDe } from './permissoes';
import { SenhaService } from './senha.service';
import { TokenOpaco, TokenService } from './token.service';
import {
  RespostaDeEu,
  RespostaDeLogin,
  UsuarioAutenticado,
  UsuarioDaResposta,
} from './tipos';
import {
  ContaDesativada,
  CredenciaisInvalidas,
} from '../comum/erros/erros-de-dominio';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';
import { AuditoriaService } from '../auditoria/auditoria.service';

/** Hash descartável, usado só para igualar o tempo de resposta do login. */
const SENHA_FALSA = 'senha-que-nao-existe-para-igualar-o-tempo-de-resposta';

const USUARIO_COM_PERFIL = {
  perfisAluno: {
    orderBy: { anoLetivo: Prisma.SortOrder.desc },
    take: 1,
    include: { curso: true },
  },
} satisfies Prisma.UsuarioInclude;

type UsuarioComPerfil = Prisma.UsuarioGetPayload<{
  include: typeof USUARIO_COM_PERFIL;
}>;

export interface ResultadoDeLogin {
  resposta: RespostaDeLogin;
  refresh: TokenOpaco;
}

export interface ResultadoDeRefresh {
  accessToken: string;
  refresh: TokenOpaco;
}

export interface DadosDaSessao {
  ip?: string;
  userAgent?: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly senhas: SenhaService,
    private readonly tokens: TokenService,
    private readonly relogio: RelogioService,
    @Inject(ENTREGADOR_DE_CREDENCIAIS)
    private readonly entregador: EntregadorDeCredenciais,
    private readonly auditoria: AuditoriaService,
  ) {}

  /**
   * `LOGIN_FALHOU` (24/11/2026): tentativa contra uma conta que existe, com a
   * senha errada ou a conta desativada. Ator nulo — ninguém se autenticou —,
   * a conta como entidade e o IP da requisição. Nunca a senha tentada.
   */
  private async registrarFalha(
    usuarioId: string,
    motivo: 'SENHA_INCORRETA' | 'CONTA_DESATIVADA',
  ): Promise<void> {
    await this.auditoria.registrar({
      acao: 'LOGIN_FALHOU',
      entidade: 'Usuario',
      entidadeId: usuarioId,
      atorId: null,
      depois: { motivo },
    });
  }

  async login(dto: LoginDto, sessao: DadosDaSessao): Promise<ResultadoDeLogin> {
    const usuario = await this.prisma.usuario.findFirst({
      where: { ...this.porIdentificador(dto.identificador), deletadoEm: null },
      include: USUARIO_COM_PERFIL,
    });

    if (usuario === null) {
      // Gasta o mesmo tempo de um argon2.verify real: sem isso, o tempo de
      // resposta revela quais contas existem.
      await this.senhas.conferir(await this.senhas.gerarHash(SENHA_FALSA), '');
      throw new CredenciaisInvalidas();
    }

    const senhaConfere = await this.senhas.conferir(
      usuario.senhaHash,
      dto.senha,
    );
    if (!senhaConfere) {
      await this.registrarFalha(usuario.id, 'SENHA_INCORRETA');
      throw new CredenciaisInvalidas();
    }

    if (!usuario.ativo) {
      await this.registrarFalha(usuario.id, 'CONTA_DESATIVADA');
      throw new ContaDesativada();
    }

    const agora = this.relogio.agora();
    const refresh = this.tokens.gerarRefreshToken();

    await this.prisma.$transaction([
      this.prisma.usuario.update({
        where: { id: usuario.id },
        data: { ultimoLoginEm: agora },
      }),
      this.prisma.sessao.create({
        data: {
          usuarioId: usuario.id,
          tokenHash: refresh.hash,
          expiraEm: refresh.expiraEm,
          ip: sessao.ip ?? null,
          userAgent: sessao.userAgent ?? null,
        },
      }),
    ]);

    const accessToken = await this.tokens.assinarAccessToken({
      sub: usuario.id,
      papel: usuario.papel,
    });

    const resposta: RespostaDeLogin = {
      accessToken,
      usuario: this.montarUsuarioDaResposta(usuario),
    };

    if (usuario.precisaTrocarSenha) {
      resposta.trocaSenhaObrigatoria = true;
    }

    return { resposta, refresh };
  }

  /**
   * Traduz o que foi digitado no login em filtro de busca.
   *
   * Matrícula não tem `@`, e-mail sempre tem — não há como um valor casar com
   * os dois. Buscar pelos dois campos ao mesmo tempo abriria uma porta para
   * alguém descobrir a matrícula alheia digitando-a no campo de e-mail.
   */
  private porIdentificador(identificador: string): Prisma.UsuarioWhereInput {
    return identificador.includes('@')
      ? { email: identificador.toLowerCase() }
      : { matricula: identificador };
  }

  /**
   * Rotaciona o refresh token: a sessão apresentada é revogada e outra nasce.
   *
   * Se o token apresentado já estava revogado, alguém está reusando um token
   * antigo — o cenário clássico de roubo de cookie. Nesse caso todas as sessões
   * do usuário caem.
   */
  async refresh(
    tokenDoCookie: string | undefined,
    dados: DadosDaSessao,
  ): Promise<ResultadoDeRefresh> {
    if (tokenDoCookie === undefined || tokenDoCookie.length === 0) {
      throw new CredenciaisInvalidas('Sessão ausente ou expirada.');
    }

    const hash = this.tokens.hashDe(tokenDoCookie);
    const sessao = await this.prisma.sessao.findUnique({
      where: { tokenHash: hash },
      include: { usuario: { include: USUARIO_COM_PERFIL } },
    });

    if (sessao === null) {
      throw new CredenciaisInvalidas('Sessão ausente ou expirada.');
    }

    const agora = this.relogio.agora();

    if (sessao.revogadaEm !== null) {
      this.logger.warn(
        `Refresh token reutilizado (usuário ${sessao.usuarioId}). Revogando todas as sessões.`,
      );
      await this.revogarSessoes(sessao.usuarioId, agora);
      throw new CredenciaisInvalidas('Sessão ausente ou expirada.');
    }

    if (sessao.expiraEm <= agora) {
      throw new CredenciaisInvalidas('Sessão ausente ou expirada.');
    }

    const usuario = sessao.usuario;

    if (usuario.deletadoEm !== null) {
      throw new CredenciaisInvalidas('Sessão ausente ou expirada.');
    }

    if (!usuario.ativo) {
      throw new ContaDesativada();
    }

    const novoRefresh = this.tokens.gerarRefreshToken();

    await this.prisma.$transaction([
      this.prisma.sessao.update({
        where: { id: sessao.id },
        data: { revogadaEm: agora },
      }),
      this.prisma.sessao.create({
        data: {
          usuarioId: usuario.id,
          tokenHash: novoRefresh.hash,
          expiraEm: novoRefresh.expiraEm,
          ip: dados.ip ?? null,
          userAgent: dados.userAgent ?? null,
        },
      }),
    ]);

    const accessToken = await this.tokens.assinarAccessToken({
      sub: usuario.id,
      papel: usuario.papel,
    });

    return { accessToken, refresh: novoRefresh };
  }

  /** Idempotente: sair duas vezes não é erro. */
  async logout(tokenDoCookie: string | undefined): Promise<void> {
    if (tokenDoCookie === undefined || tokenDoCookie.length === 0) {
      return;
    }

    await this.prisma.sessao.updateMany({
      where: { tokenHash: this.tokens.hashDe(tokenDoCookie), revogadaEm: null },
      data: { revogadaEm: this.relogio.agora() },
    });
  }

  /**
   * Derruba todas as sessões abertas de um usuário e devolve quantas caíram.
   *
   * É o que `PATCH /usuarios/:id/credenciais` (§5.2) precisa para cumprir o
   * "invalida sessões ativas", e o que `POST /usuarios/:id/resetar-senha` deve
   * chamar. Ambas as rotas são da tarefa 3; aqui fica só a capacidade.
   */
  async revogarSessoesDe(usuarioId: string): Promise<number> {
    const { count } = await this.revogarSessoes(usuarioId);
    return count;
  }

  /** Quantas sessões o usuário tem abertas agora. */
  async contarSessoesAtivas(usuarioId: string): Promise<number> {
    return this.prisma.sessao.count({
      where: {
        usuarioId,
        revogadaEm: null,
        expiraEm: { gt: this.relogio.agora() },
      },
    });
  }

  /**
   * Devolve a operação de revogação sem executá-la, para poder ser tanto
   * aguardada direto quanto composta dentro de um `$transaction`.
   */
  private revogarSessoes(
    usuarioId: string,
    agora: Date = this.relogio.agora(),
  ): Prisma.PrismaPromise<Prisma.BatchPayload> {
    return this.prisma.sessao.updateMany({
      where: { usuarioId, revogadaEm: null },
      data: { revogadaEm: agora },
    });
  }

  async eu(usuarioId: string): Promise<RespostaDeEu> {
    const usuario = await this.prisma.usuario.findFirstOrThrow({
      where: { id: usuarioId, deletadoEm: null },
      include: USUARIO_COM_PERFIL,
    });

    return {
      usuario: this.montarUsuarioDaResposta(usuario),
      permissoes: permissoesDe(usuario.papel),
    };
  }

  /** Zera `precisaTrocarSenha` e derruba as outras sessões do usuário. */
  async trocarSenha(usuarioId: string, dto: TrocarSenhaDto): Promise<void> {
    const usuario = await this.prisma.usuario.findFirstOrThrow({
      where: { id: usuarioId, deletadoEm: null },
    });

    const senhaConfere = await this.senhas.conferir(
      usuario.senhaHash,
      dto.senhaAtual,
    );
    if (!senhaConfere) {
      throw new CredenciaisInvalidas('A senha atual está incorreta.');
    }

    const senhaHash = await this.senhas.gerarHash(dto.novaSenha);

    await this.prisma.$transaction([
      this.prisma.usuario.update({
        where: { id: usuarioId },
        data: { senhaHash, precisaTrocarSenha: false },
      }),
      this.revogarSessoes(usuarioId),
    ]);
  }

  /**
   * Sempre termina sem erro, mesmo para conta inexistente — é o que impede a
   * rota de virar um oráculo de quais contas existem (§5.1).
   */
  async esqueciSenha(dto: EsqueciSenhaDto): Promise<void> {
    const usuario = await this.prisma.usuario.findFirst({
      where: {
        ...this.porIdentificador(dto.identificador),
        deletadoEm: null,
        ativo: true,
      },
    });

    if (usuario === null) {
      return;
    }

    const token = this.tokens.gerarTokenDeRedefinicao();

    await this.prisma.redefinicaoDeSenha.create({
      data: {
        usuarioId: usuario.id,
        tokenHash: token.hash,
        expiraEm: token.expiraEm,
      },
    });

    await this.entregador.entregarTokenDeRedefinicao(
      { usuarioId: usuario.id, nome: usuario.nome, email: usuario.email },
      token.valor,
    );
  }

  async redefinirSenha(dto: RedefinirSenhaDto): Promise<void> {
    const registro = await this.prisma.redefinicaoDeSenha.findUnique({
      where: { tokenHash: this.tokens.hashDe(dto.token) },
      include: { usuario: true },
    });

    const agora = this.relogio.agora();
    const invalido =
      registro === null ||
      registro.usadoEm !== null ||
      registro.expiraEm <= agora ||
      registro.usuario.deletadoEm !== null;

    if (invalido || registro === null) {
      throw new CredenciaisInvalidas('Token inválido ou expirado.');
    }

    if (!registro.usuario.ativo) {
      throw new ContaDesativada();
    }

    const senhaHash = await this.senhas.gerarHash(dto.novaSenha);

    await this.prisma.$transaction([
      this.prisma.usuario.update({
        where: { id: registro.usuarioId },
        data: { senhaHash, precisaTrocarSenha: false },
      }),
      this.prisma.redefinicaoDeSenha.update({
        where: { id: registro.id },
        data: { usadoEm: agora },
      }),
      // Trocar a senha invalida tudo que estava aberto.
      this.revogarSessoes(registro.usuarioId, agora),
    ]);
  }

  /**
   * Carrega o usuário do banco a cada requisição autenticada.
   * É o que faz `ativo = false` valer na hora, em vez de só quando o access
   * token de 15 minutos expirar.
   */
  async carregarAutenticado(usuarioId: string): Promise<UsuarioAutenticado> {
    const usuario = await this.prisma.usuario.findFirst({
      where: { id: usuarioId, deletadoEm: null },
    });

    if (usuario === null) {
      throw new CredenciaisInvalidas('Sessão ausente ou expirada.');
    }

    if (!usuario.ativo) {
      throw new ContaDesativada();
    }

    return this.paraAutenticado(usuario);
  }

  private paraAutenticado(usuario: Usuario): UsuarioAutenticado {
    return {
      id: usuario.id,
      nome: usuario.nome,
      email: usuario.email,
      matricula: usuario.matricula,
      papel: usuario.papel,
      precisaTrocarSenha: usuario.precisaTrocarSenha,
    };
  }

  private montarUsuarioDaResposta(
    usuario: UsuarioComPerfil,
  ): UsuarioDaResposta {
    // A enturmação mais recente do aluno. Evita depender de uma regra de "ano
    // letivo corrente", que a especificação ainda não define.
    const perfil = usuario.papel === Papel.ALUNO ? usuario.perfisAluno[0] : undefined;

    return {
      ...this.paraAutenticado(usuario),
      perfilAluno:
        perfil === undefined
          ? null
          : {
              anoLetivo: perfil.anoLetivo,
              serie: perfil.serie,
              turno: perfil.turno,
              curso: {
                id: perfil.curso.id,
                nome: perfil.curso.nome,
                sigla: perfil.curso.sigla,
              },
            },
    };
  }
}
