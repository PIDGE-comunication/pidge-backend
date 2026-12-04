import { Logger } from '@nestjs/common';
import { Papel } from '@prisma/client';

import { AuthService } from './auth.service';
import { SenhaService } from './senha.service';
import { TokenOpaco, TokenService } from './token.service';
import {
  ContaDesativada,
  CredenciaisInvalidas,
} from '../comum/erros/erros-de-dominio';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';
import { AuditoriaService } from '../auditoria/auditoria.service';

const AGORA = new Date('2026-08-16T12:00:00.000Z');

const REFRESH: TokenOpaco = {
  valor: 'refresh-em-claro',
  hash: 'hash-do-refresh',
  expiraEm: new Date('2026-08-23T12:00:00.000Z'),
};

const USUARIO = {
  id: 'uuid-usuario',
  nome: 'Carlos Beltrão',
  email: 'admin@pidge.local',
  matricula: null,
  senhaHash: 'hash-guardado',
  papel: Papel.ADMIN,
  ativo: true,
  precisaTrocarSenha: false,
  deletadoEm: null,
  perfisAluno: [],
};

interface Mocks {
  servico: AuthService;
  prisma: {
    usuario: {
      findFirst: jest.Mock;
      findFirstOrThrow: jest.Mock;
      update: jest.Mock;
    };
    sessao: {
      create: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
      count: jest.Mock;
    };
    redefinicaoDeSenha: {
      create: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  senhas: { gerarHash: jest.Mock; conferir: jest.Mock };
  tokens: {
    assinarAccessToken: jest.Mock;
    gerarRefreshToken: jest.Mock;
    gerarTokenDeRedefinicao: jest.Mock;
    hashDe: jest.Mock;
  };
  entregador: {
    entregarTokenDeRedefinicao: jest.Mock;
    entregarSenhaProvisoria: jest.Mock;
  };
  auditoria: { registrar: jest.Mock };
}

function montar(): Mocks {
  const prisma = {
    usuario: {
      findFirst: jest.fn(),
      findFirstOrThrow: jest.fn(),
      update: jest.fn(),
    },
    sessao: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      count: jest.fn().mockResolvedValue(0),
    },
    redefinicaoDeSenha: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    $transaction: jest.fn().mockResolvedValue([]),
  };

  const senhas = {
    gerarHash: jest.fn().mockResolvedValue('hash-novo'),
    conferir: jest.fn().mockResolvedValue(true),
  };

  const tokens = {
    assinarAccessToken: jest.fn().mockResolvedValue('access-token'),
    gerarRefreshToken: jest.fn().mockReturnValue(REFRESH),
    gerarTokenDeRedefinicao: jest.fn().mockReturnValue({
      valor: 'reset-em-claro',
      hash: 'hash-do-reset',
      expiraEm: new Date('2026-08-16T13:00:00.000Z'),
    }),
    hashDe: jest.fn((valor: string) => `sha:${valor}`),
  };

  const relogio = { agora: () => AGORA } as RelogioService;

  const entregador = {
    entregarTokenDeRedefinicao: jest.fn().mockResolvedValue(undefined),
    entregarSenhaProvisoria: jest.fn().mockResolvedValue(undefined),
  };

  const auditoria = { registrar: jest.fn().mockResolvedValue(undefined) };

  const servico = new AuthService(
    prisma as unknown as PrismaService,
    senhas as unknown as SenhaService,
    tokens as unknown as TokenService,
    relogio,
    entregador,
    auditoria as unknown as AuditoriaService,
  );

  return { servico, prisma, senhas, tokens, entregador, auditoria };
}

beforeEach(() => {
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('AuthService.login', () => {
  it('recusa e-mail inexistente sem revelar que ele não existe', async () => {
    const { servico, prisma, senhas } = montar();
    prisma.usuario.findFirst.mockResolvedValue(null);

    await expect(
      servico.login({ identificador: 'ninguem@pidge.local', senha: 'x' }, {}),
    ).rejects.toBeInstanceOf(CredenciaisInvalidas);

    // Gasta um hash mesmo sem usuário, para o tempo de resposta não denunciar.
    expect(senhas.gerarHash).toHaveBeenCalled();
    expect(senhas.conferir).toHaveBeenCalled();
  });

  it('recusa senha errada', async () => {
    const { servico, prisma, senhas } = montar();
    prisma.usuario.findFirst.mockResolvedValue(USUARIO);
    senhas.conferir.mockResolvedValue(false);

    await expect(
      servico.login({ identificador: USUARIO.email, senha: 'errada' }, {}),
    ).rejects.toBeInstanceOf(CredenciaisInvalidas);
  });

  it('recusa conta desativada, mas só depois de conferir a senha', async () => {
    const { servico, prisma } = montar();
    prisma.usuario.findFirst.mockResolvedValue({ ...USUARIO, ativo: false });

    await expect(
      servico.login({ identificador: USUARIO.email, senha: 'certa' }, {}),
    ).rejects.toBeInstanceOf(ContaDesativada);
  });

  it('devolve access token e cria a sessão', async () => {
    const { servico, prisma } = montar();
    prisma.usuario.findFirst.mockResolvedValue(USUARIO);

    const { resposta, refresh } = await servico.login(
      { identificador: USUARIO.email, senha: 'certa' },
      { ip: '10.0.0.1', userAgent: 'jest' },
    );

    expect(resposta.accessToken).toBe('access-token');
    expect(resposta.usuario.email).toBe(USUARIO.email);
    expect(resposta.usuario).not.toHaveProperty('senhaHash');
    expect(refresh).toEqual(REFRESH);
    expect(prisma.sessao.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        usuarioId: USUARIO.id,
        tokenHash: REFRESH.hash,
        ip: '10.0.0.1',
        userAgent: 'jest',
      }),
    });
  });

  it('busca por e-mail quando há @, e por matrícula quando não há', async () => {
    const { servico, prisma } = montar();
    prisma.usuario.findFirst.mockResolvedValue(USUARIO);

    await servico.login(
      { identificador: 'Admin@Pidge.local', senha: 'certa' },
      {},
    );
    expect(prisma.usuario.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { email: 'admin@pidge.local', deletadoEm: null },
      }),
    );

    await servico.login({ identificador: '20260001', senha: 'certa' }, {});
    expect(prisma.usuario.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { matricula: '20260001', deletadoEm: null },
      }),
    );
  });

  it('sinaliza trocaSenhaObrigatoria quando precisaTrocarSenha', async () => {
    const { servico, prisma } = montar();
    prisma.usuario.findFirst.mockResolvedValue({
      ...USUARIO,
      precisaTrocarSenha: true,
    });

    const { resposta } = await servico.login(
      { identificador: USUARIO.email, senha: 'certa' },
      {},
    );

    expect(resposta.trocaSenhaObrigatoria).toBe(true);
  });

  it('omite trocaSenhaObrigatoria quando a senha já foi trocada', async () => {
    const { servico, prisma } = montar();
    prisma.usuario.findFirst.mockResolvedValue(USUARIO);

    const { resposta } = await servico.login(
      { identificador: USUARIO.email, senha: 'certa' },
      {},
    );

    expect(resposta).not.toHaveProperty('trocaSenhaObrigatoria');
  });
});

describe('AuthService.refresh', () => {
  const sessaoValida = {
    id: 'uuid-sessao',
    usuarioId: USUARIO.id,
    revogadaEm: null,
    expiraEm: new Date('2026-08-23T12:00:00.000Z'),
    usuario: USUARIO,
  };

  it('recusa quando não há cookie', async () => {
    const { servico } = montar();

    await expect(servico.refresh(undefined, {})).rejects.toBeInstanceOf(
      CredenciaisInvalidas,
    );
  });

  it('recusa token desconhecido', async () => {
    const { servico, prisma } = montar();
    prisma.sessao.findUnique.mockResolvedValue(null);

    await expect(servico.refresh('qualquer', {})).rejects.toBeInstanceOf(
      CredenciaisInvalidas,
    );
  });

  it('recusa sessão expirada', async () => {
    const { servico, prisma } = montar();
    prisma.sessao.findUnique.mockResolvedValue({
      ...sessaoValida,
      expiraEm: new Date('2026-08-01T00:00:00.000Z'),
    });

    await expect(servico.refresh('token', {})).rejects.toBeInstanceOf(
      CredenciaisInvalidas,
    );
  });

  it('derruba todas as sessões quando um token revogado é reapresentado', async () => {
    const { servico, prisma } = montar();
    prisma.sessao.findUnique.mockResolvedValue({
      ...sessaoValida,
      revogadaEm: new Date('2026-08-16T11:00:00.000Z'),
    });

    await expect(servico.refresh('token-roubado', {})).rejects.toBeInstanceOf(
      CredenciaisInvalidas,
    );

    expect(prisma.sessao.updateMany).toHaveBeenCalledWith({
      where: { usuarioId: USUARIO.id, revogadaEm: null },
      data: { revogadaEm: AGORA },
    });
  });

  it('recusa quando a conta foi desativada no meio da sessão', async () => {
    const { servico, prisma } = montar();
    prisma.sessao.findUnique.mockResolvedValue({
      ...sessaoValida,
      usuario: { ...USUARIO, ativo: false },
    });

    await expect(servico.refresh('token', {})).rejects.toBeInstanceOf(
      ContaDesativada,
    );
  });

  it('rotaciona: revoga a sessão apresentada e cria outra', async () => {
    const { servico, prisma } = montar();
    prisma.sessao.findUnique.mockResolvedValue(sessaoValida);

    const resultado = await servico.refresh('token', {});

    expect(resultado.accessToken).toBe('access-token');
    expect(prisma.sessao.update).toHaveBeenCalledWith({
      where: { id: sessaoValida.id },
      data: { revogadaEm: AGORA },
    });
    expect(prisma.sessao.create).toHaveBeenCalled();
  });
});

describe('AuthService.logout', () => {
  it('revoga a sessão do cookie', async () => {
    const { servico, prisma } = montar();

    await servico.logout('token');

    expect(prisma.sessao.updateMany).toHaveBeenCalledWith({
      where: { tokenHash: 'sha:token', revogadaEm: null },
      data: { revogadaEm: AGORA },
    });
  });

  it('não faz nada quando não há cookie', async () => {
    const { servico, prisma } = montar();

    await expect(servico.logout(undefined)).resolves.toBeUndefined();
    expect(prisma.sessao.updateMany).not.toHaveBeenCalled();
  });
});

describe('AuthService.revogarSessoesDe', () => {
  it('derruba todas as sessões abertas e devolve quantas caíram', async () => {
    const { servico, prisma } = montar();
    prisma.sessao.updateMany.mockResolvedValue({ count: 3 });

    await expect(servico.revogarSessoesDe(USUARIO.id)).resolves.toBe(3);

    expect(prisma.sessao.updateMany).toHaveBeenCalledWith({
      where: { usuarioId: USUARIO.id, revogadaEm: null },
      data: { revogadaEm: AGORA },
    });
  });

  it('conta apenas sessões abertas e ainda dentro da validade', async () => {
    const { servico, prisma } = montar();
    prisma.sessao.count.mockResolvedValue(2);

    await expect(servico.contarSessoesAtivas(USUARIO.id)).resolves.toBe(2);

    expect(prisma.sessao.count).toHaveBeenCalledWith({
      where: {
        usuarioId: USUARIO.id,
        revogadaEm: null,
        expiraEm: { gt: AGORA },
      },
    });
  });
});

describe('AuthService.trocarSenha', () => {
  it('recusa quando a senha atual está errada', async () => {
    const { servico, prisma, senhas } = montar();
    prisma.usuario.findFirstOrThrow.mockResolvedValue(USUARIO);
    senhas.conferir.mockResolvedValue(false);

    await expect(
      servico.trocarSenha(USUARIO.id, {
        senhaAtual: 'errada',
        novaSenha: 'senha-nova-123',
      }),
    ).rejects.toBeInstanceOf(CredenciaisInvalidas);
  });

  it('zera precisaTrocarSenha e derruba as sessões abertas', async () => {
    const { servico, prisma } = montar();
    prisma.usuario.findFirstOrThrow.mockResolvedValue(USUARIO);

    await servico.trocarSenha(USUARIO.id, {
      senhaAtual: 'certa',
      novaSenha: 'senha-nova-123',
    });

    expect(prisma.usuario.update).toHaveBeenCalledWith({
      where: { id: USUARIO.id },
      data: { senhaHash: 'hash-novo', precisaTrocarSenha: false },
    });
    expect(prisma.sessao.updateMany).toHaveBeenCalledWith({
      where: { usuarioId: USUARIO.id, revogadaEm: null },
      data: { revogadaEm: AGORA },
    });
  });
});

describe('AuthService.esqueciSenha', () => {
  it('não vaza a inexistência da conta e não grava nada', async () => {
    const { servico, prisma } = montar();
    prisma.usuario.findFirst.mockResolvedValue(null);

    await expect(
      servico.esqueciSenha({ identificador: 'ninguem@pidge.local' }),
    ).resolves.toBeUndefined();

    expect(prisma.redefinicaoDeSenha.create).not.toHaveBeenCalled();
  });

  it('grava o hash do token, nunca o token em claro', async () => {
    const { servico, prisma } = montar();
    prisma.usuario.findFirst.mockResolvedValue(USUARIO);

    await servico.esqueciSenha({ identificador: USUARIO.email });

    expect(prisma.redefinicaoDeSenha.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        usuarioId: USUARIO.id,
        tokenHash: 'hash-do-reset',
      }),
    });

    const argumento = prisma.redefinicaoDeSenha.create.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(JSON.stringify(argumento)).not.toContain('reset-em-claro');
  });
});

describe('AuthService.redefinirSenha', () => {
  const registro = {
    id: 'uuid-reset',
    usuarioId: USUARIO.id,
    usadoEm: null,
    expiraEm: new Date('2026-08-16T13:00:00.000Z'),
    usuario: USUARIO,
  };

  it('recusa token desconhecido', async () => {
    const { servico, prisma } = montar();
    prisma.redefinicaoDeSenha.findUnique.mockResolvedValue(null);

    await expect(
      servico.redefinirSenha({ token: 'x', novaSenha: 'senha-nova-123' }),
    ).rejects.toBeInstanceOf(CredenciaisInvalidas);
  });

  it('recusa token já usado', async () => {
    const { servico, prisma } = montar();
    prisma.redefinicaoDeSenha.findUnique.mockResolvedValue({
      ...registro,
      usadoEm: new Date('2026-08-16T11:00:00.000Z'),
    });

    await expect(
      servico.redefinirSenha({ token: 'x', novaSenha: 'senha-nova-123' }),
    ).rejects.toBeInstanceOf(CredenciaisInvalidas);
  });

  it('recusa token expirado', async () => {
    const { servico, prisma } = montar();
    prisma.redefinicaoDeSenha.findUnique.mockResolvedValue({
      ...registro,
      expiraEm: new Date('2026-08-16T11:00:00.000Z'),
    });

    await expect(
      servico.redefinirSenha({ token: 'x', novaSenha: 'senha-nova-123' }),
    ).rejects.toBeInstanceOf(CredenciaisInvalidas);
  });

  it('troca a senha, marca o token como usado e derruba as sessões', async () => {
    const { servico, prisma } = montar();
    prisma.redefinicaoDeSenha.findUnique.mockResolvedValue(registro);

    await servico.redefinirSenha({ token: 'x', novaSenha: 'senha-nova-123' });

    expect(prisma.usuario.update).toHaveBeenCalledWith({
      where: { id: USUARIO.id },
      data: { senhaHash: 'hash-novo', precisaTrocarSenha: false },
    });
    expect(prisma.redefinicaoDeSenha.update).toHaveBeenCalledWith({
      where: { id: registro.id },
      data: { usadoEm: AGORA },
    });
    expect(prisma.sessao.updateMany).toHaveBeenCalled();
  });
});

describe('AuthService.carregarAutenticado', () => {
  it('recusa usuário inexistente ou excluído', async () => {
    const { servico, prisma } = montar();
    prisma.usuario.findFirst.mockResolvedValue(null);

    await expect(servico.carregarAutenticado('uuid')).rejects.toBeInstanceOf(
      CredenciaisInvalidas,
    );
  });

  it('recusa conta desativada na hora, sem esperar o token expirar', async () => {
    const { servico, prisma } = montar();
    prisma.usuario.findFirst.mockResolvedValue({ ...USUARIO, ativo: false });

    await expect(servico.carregarAutenticado('uuid')).rejects.toBeInstanceOf(
      ContaDesativada,
    );
  });

  it('devolve o usuário sem o hash da senha', async () => {
    const { servico, prisma } = montar();
    prisma.usuario.findFirst.mockResolvedValue(USUARIO);

    const usuario = await servico.carregarAutenticado(USUARIO.id);

    expect(usuario).toEqual({
      id: USUARIO.id,
      nome: USUARIO.nome,
      email: USUARIO.email,
      matricula: null,
      papel: USUARIO.papel,
      precisaTrocarSenha: false,
    });
  });
});
