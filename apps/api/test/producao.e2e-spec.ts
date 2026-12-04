import { INestApplication } from '@nestjs/common';
import { Papel } from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types';

import { criarUsuario, subirAplicacao, SUFIXO_DE_TESTE } from './ambiente';
import { PrismaService } from '../src/comum/prisma/prisma.service';

const LOGIN = '/api/v1/auth/login';
const ESQUECI = '/api/v1/auth/senha/esqueci';
const EMAIL = `e2e.producao${SUFIXO_DE_TESTE}`;
const PENDENTE = `e2e.producao.pendente${SUFIXO_DE_TESTE}`;
const SENHA = 'SenhaDeTeste@2026';

const VARIAVEIS = {
  LOGIN_LIMITE_POR_IDENTIFICADOR: '3',
  LOGIN_LIMITE_POR_IP: '8',
  PROXIES_CONFIAVEIS: '1',
};

describe('Produção (e2e)', () => {
  const antes = new Map<string, string | undefined>();
  let app: INestApplication;
  let prisma: PrismaService;
  let servidor: App;

  beforeAll(() => {
    for (const [nome, valor] of Object.entries(VARIAVEIS)) {
      antes.set(nome, process.env[nome]);
      process.env[nome] = valor;
    }
  });

  afterAll(() => {
    for (const [nome, valor] of antes) {
      if (valor === undefined) delete process.env[nome];
      else process.env[nome] = valor;
    }
  });

  // Aplicação nova por teste: o contador do limite vive na memória dela.
  beforeEach(async () => {
    ({ app, prisma, servidor } = await subirAplicacao(VARIAVEIS));
    await limpar();
    await criarUsuario(prisma, EMAIL, Papel.ADMIN);
  });

  afterEach(async () => {
    await limpar();
    await app.close();
  });

  async function limpar(): Promise<void> {
    const contas = await prisma.usuario.findMany({
      where: { email: { in: [EMAIL, PENDENTE] } },
      select: { id: true },
    });
    const ids = contas.map(({ id }) => id);
    await prisma.logAuditoria.deleteMany({ where: { entidadeId: { in: ids } } });
    await prisma.usuario.deleteMany({ where: { id: { in: ids } } });
  }

  function tentar(identificador: string, ip = '203.0.113.1', senha = 'errada') {
    return request(servidor)
      .post(LOGIN)
      .set('X-Forwarded-For', ip)
      .send({ identificador, senha });
  }

  it('GET /saude é público e confere o banco', async () => {
    const resposta = await request(servidor).get('/api/v1/saude').expect(200);
    expect(resposta.body).toEqual({ status: 'OK', banco: true });
  });

  it('GET /saude responde 503 sem o banco', async () => {
    jest.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('caiu'));

    const resposta = await request(servidor).get('/api/v1/saude').expect(503);
    expect(resposta.body).toEqual({ status: 'INDISPONIVEL', banco: false });
  });

  it('manda os cabeçalhos do helmet e não se identifica', async () => {
    const { headers } = await request(servidor).get('/api/v1/saude');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['strict-transport-security']).toBe('max-age=31536000');
    expect(headers['x-powered-by']).toBeUndefined();
  });

  it('429 MUITAS_TENTATIVAS depois do limite, mesmo trocando caixa e espaço', async () => {
    await tentar(EMAIL).expect(401);
    await tentar(EMAIL.toUpperCase()).expect(401);
    await tentar(` ${EMAIL} `).expect(401);

    const resposta = await tentar(EMAIL, undefined, SENHA).expect(429);
    const corpo = resposta.body as {
      codigo: string;
      detalhes: { tenteNovamenteEmSegundos: number };
    };
    expect(corpo.codigo).toBe('MUITAS_TENTATIVAS');
    expect(corpo.detalhes.tenteNovamenteEmSegundos).toBeGreaterThan(0);
    expect(corpo.detalhes.tenteNovamenteEmSegundos).toBeLessThanOrEqual(60);
  });

  it('não bloqueia a conta: de outro IP o dono entra', async () => {
    for (let i = 0; i < 4; i += 1) await tentar(EMAIL);

    await tentar(EMAIL, '203.0.113.2', SENHA).expect(200);
  });

  it('o teto por IP vale somando contas diferentes', async () => {
    for (let i = 0; i < 8; i += 1) {
      await tentar(`ninguem${String(i)}`).expect(401);
    }
    await tentar('mais-um').expect(429);
  });

  it('só confia no último X-Forwarded-For, o que o proxy escreveu', async () => {
    for (let i = 0; i < 3; i += 1) {
      await tentar(EMAIL, `198.51.100.${String(i)}, 203.0.113.9`).expect(401);
    }
    await tentar(EMAIL, '198.51.100.99, 203.0.113.9').expect(429);
  });

  it('limita também o "esqueci a senha"', async () => {
    const pedir = () =>
      request(servidor).post(ESQUECI).send({ identificador: 'ninguem' });

    for (let i = 0; i < 3; i += 1) await pedir().expect(202);
    await pedir().expect(429);
  });

  it('LOGIN_FALHOU registra conta, motivo e IP, sem a senha tentada', async () => {
    await tentar(EMAIL, '203.0.113.7', 'senha-secreta-tentada').expect(401);
    const { id } = await prisma.usuario.findFirstOrThrow({
      where: { email: EMAIL },
    });

    const logs = await prisma.logAuditoria.findMany({
      where: { acao: 'LOGIN_FALHOU', entidadeId: id },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      atorId: null,
      entidade: 'Usuario',
      ip: '203.0.113.7',
      payloadDepois: { motivo: 'SENHA_INCORRETA' },
    });
    expect(JSON.stringify(logs)).not.toContain('senha-secreta-tentada');
  });

  it('LOGIN_FALHOU distingue conta desativada', async () => {
    const { id } = await prisma.usuario.update({
      where: { email: EMAIL },
      data: { ativo: false },
    });
    await tentar(EMAIL, undefined, SENHA).expect(403);

    const log = await prisma.logAuditoria.findFirstOrThrow({
      where: { acao: 'LOGIN_FALHOU', entidadeId: id },
    });
    expect(log.payloadDepois).toEqual({ motivo: 'CONTA_DESATIVADA' });
  });

  // Dívida da tarefa 3: docs/pendencias-tecnicas.md, item 6.
  it('403 TROCA_DE_SENHA_OBRIGATORIA em rota comum, com /auth/eu liberada', async () => {
    const id = await criarUsuario(prisma, PENDENTE, Papel.ADMIN);
    await prisma.usuario.update({
      where: { id },
      data: { precisaTrocarSenha: true },
    });
    const login = await tentar(PENDENTE, undefined, SENHA).expect(200);
    const token = (login.body as { accessToken: string }).accessToken;

    const resposta = await request(servidor)
      .get('/api/v1/cursos')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect((resposta.body as { codigo: string }).codigo).toBe(
      'TROCA_DE_SENHA_OBRIGATORIA',
    );

    await request(servidor)
      .get('/api/v1/auth/eu')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });
});
