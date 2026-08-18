import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Papel } from '@prisma/client';

import { AuthService } from '../auth.service';
import { CHAVE_PAPEIS, CHAVE_PUBLICO, CHAVE_SENHA_PENDENTE } from '../decorators';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PapeisGuard } from './papeis.guard';
import { RequisicaoAutenticada } from '../requisicao-autenticada';
import { TokenService } from '../token.service';
import { TrocaDeSenhaGuard } from './troca-de-senha.guard';
import { UsuarioAutenticado } from '../tipos';
import {
  CredenciaisInvalidas,
  SemPermissao,
  TrocaDeSenhaObrigatoria,
} from '../../comum/erros/erros-de-dominio';

const USUARIO: UsuarioAutenticado = {
  id: 'uuid-usuario',
  nome: 'Carlos Beltrão',
  email: 'admin@pidge.local',
  matricula: null,
  papel: Papel.ADMIN,
  precisaTrocarSenha: false,
};

function criarContexto(
  requisicao: Partial<RequisicaoAutenticada> = {},
): { contexto: ExecutionContext; requisicao: Partial<RequisicaoAutenticada> } {
  const contexto = {
    getHandler: () => function handler(): void {},
    getClass: () => class Controller {},
    switchToHttp: () => ({ getRequest: () => requisicao }),
  } as unknown as ExecutionContext;

  return { contexto, requisicao };
}

/** Reflector que devolve o valor pedido para uma chave de metadado. */
function reflectorCom(metadados: Record<string, unknown>): Reflector {
  return {
    getAllAndOverride: (chave: string) => metadados[chave],
  } as unknown as Reflector;
}

describe('JwtAuthGuard', () => {
  const tokens = { lerAccessToken: jest.fn() } as unknown as TokenService;
  const auth = { carregarAutenticado: jest.fn() } as unknown as AuthService;

  beforeEach(() => jest.resetAllMocks());

  it('libera rota marcada com @Publico sem olhar o header', async () => {
    const guard = new JwtAuthGuard(
      reflectorCom({ [CHAVE_PUBLICO]: true }),
      tokens,
      auth,
    );
    const { contexto } = criarContexto({ headers: {} });

    await expect(guard.canActivate(contexto)).resolves.toBe(true);
    expect(tokens.lerAccessToken).not.toHaveBeenCalled();
  });

  it('recusa requisição sem header Authorization', async () => {
    const guard = new JwtAuthGuard(reflectorCom({}), tokens, auth);
    const { contexto } = criarContexto({ headers: {} });

    await expect(guard.canActivate(contexto)).rejects.toBeInstanceOf(
      CredenciaisInvalidas,
    );
  });

  it('recusa header que não seja Bearer', async () => {
    const guard = new JwtAuthGuard(reflectorCom({}), tokens, auth);
    const { contexto } = criarContexto({
      headers: { authorization: 'Basic YWJjOjEyMw==' },
    });

    await expect(guard.canActivate(contexto)).rejects.toBeInstanceOf(
      CredenciaisInvalidas,
    );
  });

  it('recusa token inválido', async () => {
    jest
      .spyOn(tokens, 'lerAccessToken')
      .mockRejectedValue(new Error('jwt malformed'));
    const guard = new JwtAuthGuard(reflectorCom({}), tokens, auth);
    const { contexto } = criarContexto({
      headers: { authorization: 'Bearer token-podre' },
    });

    await expect(guard.canActivate(contexto)).rejects.toBeInstanceOf(
      CredenciaisInvalidas,
    );
  });

  it('resolve o usuário no banco e o anexa à requisição', async () => {
    jest
      .spyOn(tokens, 'lerAccessToken')
      .mockResolvedValue({ sub: USUARIO.id, papel: USUARIO.papel });
    jest.spyOn(auth, 'carregarAutenticado').mockResolvedValue(USUARIO);

    const guard = new JwtAuthGuard(reflectorCom({}), tokens, auth);
    const { contexto, requisicao } = criarContexto({
      headers: { authorization: 'Bearer token-bom' },
    });

    await expect(guard.canActivate(contexto)).resolves.toBe(true);
    expect(auth.carregarAutenticado).toHaveBeenCalledWith(USUARIO.id);
    expect(requisicao.usuario).toEqual(USUARIO);
  });
});

describe('TrocaDeSenhaGuard', () => {
  const pendente: UsuarioAutenticado = { ...USUARIO, precisaTrocarSenha: true };

  it('bloqueia quem está com a troca de senha pendente', () => {
    const guard = new TrocaDeSenhaGuard(reflectorCom({}));
    const { contexto } = criarContexto({ usuario: pendente });

    expect(() => guard.canActivate(contexto)).toThrow(TrocaDeSenhaObrigatoria);
  });

  it('libera a rota de troca de senha', () => {
    const guard = new TrocaDeSenhaGuard(
      reflectorCom({ [CHAVE_SENHA_PENDENTE]: true }),
    );
    const { contexto } = criarContexto({ usuario: pendente });

    expect(guard.canActivate(contexto)).toBe(true);
  });

  it('libera rota pública', () => {
    const guard = new TrocaDeSenhaGuard(reflectorCom({ [CHAVE_PUBLICO]: true }));
    const { contexto } = criarContexto({});

    expect(guard.canActivate(contexto)).toBe(true);
  });

  it('deixa passar quem já trocou a senha', () => {
    const guard = new TrocaDeSenhaGuard(reflectorCom({}));
    const { contexto } = criarContexto({ usuario: USUARIO });

    expect(guard.canActivate(contexto)).toBe(true);
  });
});

describe('PapeisGuard', () => {
  it('libera rota sem @Papeis', () => {
    const guard = new PapeisGuard(reflectorCom({}));
    const { contexto } = criarContexto({ usuario: USUARIO });

    expect(guard.canActivate(contexto)).toBe(true);
  });

  it('libera quando o papel está na lista', () => {
    const guard = new PapeisGuard(
      reflectorCom({ [CHAVE_PAPEIS]: [Papel.ADMIN, Papel.GREMIO] }),
    );
    const { contexto } = criarContexto({ usuario: USUARIO });

    expect(guard.canActivate(contexto)).toBe(true);
  });

  it('recusa com SEM_PERMISSAO quando o papel não está na lista', () => {
    const guard = new PapeisGuard(
      reflectorCom({ [CHAVE_PAPEIS]: [Papel.SUPER_ADMIN] }),
    );
    const { contexto } = criarContexto({ usuario: USUARIO });

    expect(() => guard.canActivate(contexto)).toThrow(SemPermissao);
  });

  it('recusa quando não há usuário na requisição', () => {
    const guard = new PapeisGuard(
      reflectorCom({ [CHAVE_PAPEIS]: [Papel.ADMIN] }),
    );
    const { contexto } = criarContexto({});

    expect(() => guard.canActivate(contexto)).toThrow(SemPermissao);
  });
});
