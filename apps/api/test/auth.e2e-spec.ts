import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Papel } from '@prisma/client';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { App } from 'supertest/types';

import { AppModule } from '../src/app.module';
import { NOME_DO_COOKIE_DE_REFRESH } from '../src/auth/cookie-de-refresh';
import { PrismaService } from '../src/comum/prisma/prisma.service';
import { TokenService } from '../src/auth/token.service';

const BASE = '/api/v1/auth';
const SENHA = 'SenhaDeTeste@2026';
const NOVA_SENHA = 'OutraSenha@2026';

const EMAIL_NORMAL = 'e2e.normal@pidge.test';
const EMAIL_PENDENTE = 'e2e.pendente@pidge.test';
const EMAIL_INATIVO = 'e2e.inativo@pidge.test';
const EMAILS = [EMAIL_NORMAL, EMAIL_PENDENTE, EMAIL_INATIVO];
const MATRICULA_ALUNO = 'ZZE2E0001';

/** Devolve o valor do cookie de refresh presente na resposta. */
function extrairRefresh(cabecalhos: Record<string, unknown>): string {
  const cookies = cabecalhos['set-cookie'];
  const lista = Array.isArray(cookies) ? (cookies as string[]) : [];
  const alvo = lista.find((c) => c.startsWith(`${NOME_DO_COOKIE_DE_REFRESH}=`));

  if (alvo === undefined) {
    throw new Error('Resposta não trouxe o cookie de refresh.');
  }

  return alvo.split(';')[0];
}

describe('Auth (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let servidor: App;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = modulo.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    prisma = app.get(PrismaService);
    servidor = app.getHttpServer() as App;

    await limpar();

    const senhaHash = await argon2.hash(SENHA);
    await prisma.usuario.createMany({
      data: [
        {
          nome: 'Normal E2E',
          email: EMAIL_NORMAL,
          senhaHash,
          papel: Papel.ADMIN,
          precisaTrocarSenha: false,
        },
        {
          nome: 'Pendente E2E',
          email: EMAIL_PENDENTE,
          senhaHash,
          papel: Papel.ADMIN,
          precisaTrocarSenha: true,
        },
        {
          nome: 'Inativo E2E',
          email: EMAIL_INATIVO,
          senhaHash,
          papel: Papel.ADMIN,
          precisaTrocarSenha: false,
          ativo: false,
        },
        // O aluno da escola: entra pela matrícula e não tem e-mail nenhum.
        {
          nome: 'Aluno E2E',
          email: null,
          matricula: MATRICULA_ALUNO,
          senhaHash,
          papel: Papel.ALUNO,
          precisaTrocarSenha: false,
        },
      ],
    });
  });

  afterAll(async () => {
    await limpar();
    await app.close();
  });

  async function limpar(): Promise<void> {
    // Sessões e tokens caem em cascata junto com o usuário.
    await prisma.usuario.deleteMany({
      where: { OR: [{ email: { in: EMAILS } }, { matricula: MATRICULA_ALUNO }] },
    });
  }

  async function autenticar(
    email = EMAIL_NORMAL,
    senha = SENHA,
  ): Promise<{ accessToken: string; refresh: string }> {
    const resposta = await request(servidor)
      .post(`${BASE}/login`)
      .send({ identificador: email, senha })
      .expect(200);

    return {
      accessToken: (resposta.body as { accessToken: string }).accessToken,
      refresh: extrairRefresh(resposta.headers),
    };
  }

  describe('POST /auth/login', () => {
    it('recusa senha errada com CREDENCIAIS_INVALIDAS', async () => {
      const { body } = await request(servidor)
        .post(`${BASE}/login`)
        .send({ identificador: EMAIL_NORMAL, senha: 'errada' })
        .expect(401);

      expect(body).toMatchObject({
        statusCode: 401,
        codigo: 'CREDENCIAIS_INVALIDAS',
        caminho: `${BASE}/login`,
      });
      expect(body).toHaveProperty('timestamp');
    });

    it('recusa e-mail inexistente com o mesmo código', async () => {
      const { body } = await request(servidor)
        .post(`${BASE}/login`)
        .send({ identificador: 'nao.existe@pidge.test', senha: SENHA })
        .expect(401);

      expect(body).toMatchObject({ codigo: 'CREDENCIAIS_INVALIDAS' });
    });

    it('recusa conta desativada com CONTA_DESATIVADA', async () => {
      const { body } = await request(servidor)
        .post(`${BASE}/login`)
        .send({ identificador: EMAIL_INATIVO, senha: SENHA })
        .expect(403);

      expect(body).toMatchObject({ codigo: 'CONTA_DESATIVADA' });
    });

    it('rejeita corpo inválido pelo ValidationPipe', async () => {
      const { body } = await request(servidor)
        .post(`${BASE}/login`)
        .send({ identificador: 'nao-e-email', senha: '' })
        .expect(400);

      expect(body).toMatchObject({ statusCode: 400, codigo: 'BAD_REQUEST' });
      expect(body.detalhes.mensagens.length).toBeGreaterThan(0);
    });

    it('rejeita campo desconhecido (forbidNonWhitelisted)', async () => {
      await request(servidor)
        .post(`${BASE}/login`)
        .send({ identificador: EMAIL_NORMAL, senha: SENHA, papel: 'SUPER_ADMIN' })
        .expect(400);
    });

    it('autentica e devolve access token + cookie httpOnly', async () => {
      const resposta = await request(servidor)
        .post(`${BASE}/login`)
        .send({ identificador: EMAIL_NORMAL, senha: SENHA })
        .expect(200);

      expect(resposta.body.accessToken).toEqual(expect.any(String));
      expect(resposta.body.usuario.email).toBe(EMAIL_NORMAL);
      expect(resposta.body.usuario).not.toHaveProperty('senhaHash');
      expect(resposta.body).not.toHaveProperty('trocaSenhaObrigatoria');

      const cookies = resposta.headers['set-cookie'] as unknown as string[];
      const refresh = cookies.find((c) =>
        c.startsWith(NOME_DO_COOKIE_DE_REFRESH),
      );
      expect(refresh).toContain('HttpOnly');
      expect(refresh).toContain('SameSite=Lax');
      expect(refresh).toContain('Path=/api/v1/auth');
    });

    it('aluno entra pela matrícula, sem ter e-mail', async () => {
      const { body } = await request(servidor)
        .post(`${BASE}/login`)
        .send({ identificador: MATRICULA_ALUNO, senha: SENHA })
        .expect(200);

      expect(body.usuario.matricula).toBe(MATRICULA_ALUNO);
      expect(body.usuario.email).toBeNull();
      expect(body.accessToken).toEqual(expect.any(String));
    });

    it('matrícula inexistente cai no mesmo CREDENCIAIS_INVALIDAS', async () => {
      const { body } = await request(servidor)
        .post(`${BASE}/login`)
        .send({ identificador: 'ZZE2E9999', senha: SENHA })
        .expect(401);

      expect(body).toMatchObject({ codigo: 'CREDENCIAIS_INVALIDAS' });
    });

    it('sinaliza trocaSenhaObrigatoria para quem tem senha provisória', async () => {
      const { body } = await request(servidor)
        .post(`${BASE}/login`)
        .send({ identificador: EMAIL_PENDENTE, senha: SENHA })
        .expect(200);

      expect(body.trocaSenhaObrigatoria).toBe(true);
    });
  });

  describe('GET /auth/eu', () => {
    it('recusa sem token', async () => {
      const { body } = await request(servidor).get(`${BASE}/eu`).expect(401);

      expect(body).toMatchObject({ codigo: 'CREDENCIAIS_INVALIDAS' });
    });

    it('recusa token podre', async () => {
      await request(servidor)
        .get(`${BASE}/eu`)
        .set('Authorization', 'Bearer nao-e-um-jwt')
        .expect(401);
    });

    it('devolve usuário e permissões efetivas da seção 7', async () => {
      const { accessToken } = await autenticar();

      const { body } = await request(servidor)
        .get(`${BASE}/eu`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(body.usuario.email).toBe(EMAIL_NORMAL);
      expect(body.usuario.perfilAluno).toBeNull();
      expect(body.permissoes).toMatchObject({
        criarComunicado: true,
        publicarDireto: true,
        gerenciarContas: false,
        verParticipantes: 'proprios',
      });
    });

    it('continua acessível a quem está com senha provisória', async () => {
      const { accessToken } = await autenticar(EMAIL_PENDENTE);

      const { body } = await request(servidor)
        .get(`${BASE}/eu`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(body.usuario.precisaTrocarSenha).toBe(true);
    });
  });

  describe('POST /auth/refresh', () => {
    it('recusa sem cookie', async () => {
      await request(servidor).post(`${BASE}/refresh`).expect(401);
    });

    it('rotaciona o token e devolve um novo access token', async () => {
      const { refresh } = await autenticar();

      const resposta = await request(servidor)
        .post(`${BASE}/refresh`)
        .set('Cookie', refresh)
        .expect(200);

      expect(resposta.body.accessToken).toEqual(expect.any(String));
      expect(extrairRefresh(resposta.headers)).not.toBe(refresh);
    });

    it('derruba a sessão inteira se o token antigo for reapresentado', async () => {
      const { refresh } = await autenticar();

      const rotacionado = await request(servidor)
        .post(`${BASE}/refresh`)
        .set('Cookie', refresh)
        .expect(200);
      const novo = extrairRefresh(rotacionado.headers);

      // Reuso do token já rotacionado: sinal clássico de cookie roubado.
      await request(servidor)
        .post(`${BASE}/refresh`)
        .set('Cookie', refresh)
        .expect(401);

      // E o token novo também morre junto.
      await request(servidor)
        .post(`${BASE}/refresh`)
        .set('Cookie', novo)
        .expect(401);
    });
  });

  describe('POST /auth/logout', () => {
    it('revoga a sessão atual', async () => {
      const { accessToken, refresh } = await autenticar();

      await request(servidor)
        .post(`${BASE}/logout`)
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Cookie', refresh)
        .expect(204);

      await request(servidor)
        .post(`${BASE}/refresh`)
        .set('Cookie', refresh)
        .expect(401);
    });

    it('funciona para quem está com senha provisória', async () => {
      const { accessToken, refresh } = await autenticar(EMAIL_PENDENTE);

      await request(servidor)
        .post(`${BASE}/logout`)
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Cookie', refresh)
        .expect(204);
    });
  });

  // Antes de `POST /auth/trocar-senha`, que zera a flag da conta pendente.
  describe('senha provisória fora de /auth (tabela 4.1)', () => {
    it('barra rota protegida com 403 TROCA_DE_SENHA_OBRIGATORIA', async () => {
      const { accessToken } = await autenticar(EMAIL_PENDENTE);

      // `GET /cursos` é de qualquer autenticado: o que barra é a senha, não o papel.
      const { body } = await request(servidor)
        .get('/api/v1/cursos')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(403);

      expect(body).toMatchObject({
        statusCode: 403,
        codigo: 'TROCA_DE_SENHA_OBRIGATORIA',
        caminho: '/api/v1/cursos',
      });
    });

    it('a mesma sessão barrada segue com /auth/eu e /auth/logout liberadas', async () => {
      const { accessToken, refresh } = await autenticar(EMAIL_PENDENTE);

      await request(servidor)
        .get('/api/v1/cursos')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(403);

      await request(servidor)
        .get(`${BASE}/eu`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      await request(servidor)
        .post(`${BASE}/logout`)
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Cookie', refresh)
        .expect(204);
    });

    it('trocar a senha destrava a rota que estava barrada', async () => {
      const { accessToken } = await autenticar(EMAIL_PENDENTE);

      await request(servidor)
        .post(`${BASE}/trocar-senha`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ senhaAtual: SENHA, novaSenha: NOVA_SENHA })
        .expect(204);

      const depois = await autenticar(EMAIL_PENDENTE, NOVA_SENHA);
      await request(servidor)
        .get('/api/v1/cursos')
        .set('Authorization', `Bearer ${depois.accessToken}`)
        .expect(200);

      // Devolve a conta ao estado pendente: o bloco seguinte parte dele.
      await prisma.usuario.update({
        where: { email: EMAIL_PENDENTE },
        data: {
          senhaHash: await argon2.hash(SENHA),
          precisaTrocarSenha: true,
        },
      });
    });
  });

  describe('POST /auth/trocar-senha', () => {
    it('recusa quando a senha atual está errada', async () => {
      const { accessToken } = await autenticar();

      const { body } = await request(servidor)
        .post(`${BASE}/trocar-senha`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ senhaAtual: 'errada', novaSenha: NOVA_SENHA })
        .expect(401);

      expect(body).toMatchObject({ codigo: 'CREDENCIAIS_INVALIDAS' });
    });

    it('recusa nova senha curta demais', async () => {
      const { accessToken } = await autenticar();

      await request(servidor)
        .post(`${BASE}/trocar-senha`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ senhaAtual: SENHA, novaSenha: 'curta' })
        .expect(400);
    });

    it('libera a rota para quem está com a troca pendente e zera a flag', async () => {
      const { accessToken, refresh } = await autenticar(EMAIL_PENDENTE);

      await request(servidor)
        .post(`${BASE}/trocar-senha`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ senhaAtual: SENHA, novaSenha: NOVA_SENHA })
        .expect(204);

      // A troca derruba as sessões abertas.
      await request(servidor)
        .post(`${BASE}/refresh`)
        .set('Cookie', refresh)
        .expect(401);

      // Login com a nova senha já entra sem a flag.
      const { body } = await request(servidor)
        .post(`${BASE}/login`)
        .send({ identificador: EMAIL_PENDENTE, senha: NOVA_SENHA })
        .expect(200);

      expect(body).not.toHaveProperty('trocaSenhaObrigatoria');

      // A senha antiga deixou de valer.
      await request(servidor)
        .post(`${BASE}/login`)
        .send({ identificador: EMAIL_PENDENTE, senha: SENHA })
        .expect(401);
    });
  });

  describe('POST /auth/senha/esqueci', () => {
    it('responde 202 para conta existente', async () => {
      await request(servidor)
        .post(`${BASE}/senha/esqueci`)
        .send({ identificador: EMAIL_NORMAL })
        .expect(202);
    });

    it('responde 202 também para conta inexistente, sem vazar nada', async () => {
      const resposta = await request(servidor)
        .post(`${BASE}/senha/esqueci`)
        .send({ identificador: 'nao.existe@pidge.test' })
        .expect(202);

      expect(resposta.body).toEqual({});
    });
  });

  describe('POST /auth/senha/redefinir', () => {
    it('recusa token inválido', async () => {
      const { body } = await request(servidor)
        .post(`${BASE}/senha/redefinir`)
        .send({ token: 'token-que-nao-existe', novaSenha: NOVA_SENHA })
        .expect(401);

      expect(body).toMatchObject({ codigo: 'CREDENCIAIS_INVALIDAS' });
    });

    it('redefine a senha com um token válido e o invalida em seguida', async () => {
      const usuario = await prisma.usuario.findFirstOrThrow({
        where: { email: EMAIL_NORMAL },
      });

      // O token em claro só existe no momento da emissão; aqui ele é fabricado
      // direto no banco, que é o que o serviço vai conferir.
      const token = app.get(TokenService).gerarTokenDeRedefinicao();
      await prisma.redefinicaoDeSenha.create({
        data: {
          usuarioId: usuario.id,
          tokenHash: token.hash,
          expiraEm: token.expiraEm,
        },
      });

      await request(servidor)
        .post(`${BASE}/senha/redefinir`)
        .send({ token: token.valor, novaSenha: NOVA_SENHA })
        .expect(204);

      await request(servidor)
        .post(`${BASE}/login`)
        .send({ identificador: EMAIL_NORMAL, senha: NOVA_SENHA })
        .expect(200);

      // Token de uso único.
      await request(servidor)
        .post(`${BASE}/senha/redefinir`)
        .send({ token: token.valor, novaSenha: SENHA })
        .expect(401);
    });
  });
});
