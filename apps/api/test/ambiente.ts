import { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { Papel } from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types';

import { AppModule } from '../src/app.module';
import { gerarHashDeSenha } from '../src/auth/hash-de-senha';
import { PrismaService } from '../src/comum/prisma/prisma.service';
import { configurarAplicacao } from '../src/configurar-aplicacao';

export const SENHA_DE_TESTE = 'SenhaDeTeste@2026';

/** Sufixo comum a tudo que os testes criam, para a limpeza ser cirúrgica. */
export const SUFIXO_DE_TESTE = '@pidge.test';

export interface Ambiente {
  app: INestApplication;
  prisma: PrismaService;
  servidor: App;
}

/** Sobe a aplicação com a mesma configuração do main.ts. */
export async function subirAplicacao(): Promise<Ambiente> {
  // A rotina de hora em hora arquivaria e apagaria dados no meio de um suite.
  // Quem testa a manutenção chama `ManutencaoService.executar()` direto.
  process.env.ROTINAS_HABILITADAS = 'false';
  // Os suites fazem dezenas de logins por minuto do mesmo IP. Quem testa o
  // limite (429) define valores baixos antes de subir a aplicação.
  process.env.LOGIN_LIMITE_POR_IDENTIFICADOR ??= '1000';
  process.env.LOGIN_LIMITE_POR_IP ??= '100000';

  const modulo = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = modulo.createNestApplication<NestExpressApplication>();
  configurarAplicacao(app);
  await app.init();

  return {
    app,
    prisma: app.get(PrismaService),
    servidor: app.getHttpServer() as App,
  };
}

/**
 * Cria um usuário direto no banco, já com a senha trocada — contas feitas pela
 * API nascem com `precisaTrocarSenha`, o que barraria as rotas protegidas.
 *
 * `matricula` é o login do aluno; para gestão fica nula.
 */
export async function criarUsuario(
  prisma: PrismaService,
  email: string,
  papel: Papel,
  matricula?: string,
): Promise<string> {
  const usuario = await prisma.usuario.create({
    data: {
      nome: `Usuário ${papel}`,
      email,
      matricula: matricula ?? null,
      senhaHash: await gerarHashDeSenha(SENHA_DE_TESTE),
      papel,
      precisaTrocarSenha: false,
    },
    select: { id: true },
  });

  return usuario.id;
}

/** `identificador` é e-mail para a gestão e matrícula para o aluno. */
export async function autenticar(
  servidor: App,
  identificador: string,
  senha = SENHA_DE_TESTE,
): Promise<string> {
  const resposta = await request(servidor)
    .post('/api/v1/auth/login')
    .send({ identificador, senha })
    .expect(200);

  return (resposta.body as { accessToken: string }).accessToken;
}

/**
 * Matrícula que passa pela API precisa ter 8 dígitos (src/usuarios/matricula.ts),
 * então não pode usar o prefixo ZZ. "9999" seria o ano 9999: nenhuma RM real
 * começa assim, e a limpeza acha a conta por ele.
 */
export const PREFIXO_DE_MATRICULA_DE_TESTE = '9999';

/** Chame antes de apagar as contas de teste: depois não há como achar os logs. */
export async function limparFalhasDeLogin(prisma: PrismaService): Promise<void> {
  // LOGIN_FALHOU tem ator nulo: só se acha pela conta que foi alvo.
  const contas = await prisma.usuario.findMany({
    where: {
      OR: [
        { email: { contains: SUFIXO_DE_TESTE } },
        { nome: { startsWith: 'E2E ' } },
        { matricula: { startsWith: 'ZZ' } },
        { matricula: { startsWith: PREFIXO_DE_MATRICULA_DE_TESTE } },
      ],
    },
    select: { id: true },
  });
  await prisma.logAuditoria.deleteMany({
    where: { acao: 'LOGIN_FALHOU', entidadeId: { in: contas.map(({ id }) => id) } },
  });
}

/**
 * Remove tudo que os testes criaram.
 *
 * A ordem importa: `Comunicado.autor` é relação obrigatória sem `onDelete`, o
 * que no Prisma significa `Restrict` — apagar o usuário antes do comunicado
 * falharia.
 */
export async function limparDadosDeTeste(prisma: PrismaService): Promise<void> {
  await prisma.comunicado.deleteMany({
    where: {
      OR: [
        { titulo: { startsWith: 'E2E ' } },
        { autor: { email: { contains: SUFIXO_DE_TESTE } } },
      ],
    },
  });
  // Os testes notificam contas que não são de teste — os Super Admins e os
  // alunos do seed — e essas não saem na cascata do usuário. Toda notificação
  // cita o título do comunicado, e todo comunicado de teste começa com "E2E ".
  await prisma.notificacao.deleteMany({
    where: { mensagem: { contains: '"E2E ' } },
  });
  // Apagar o usuário só anularia `atorId`, deixando o log órfão para trás.
  await prisma.logAuditoria.deleteMany({
    where: {
      ator: {
        OR: [
          { email: { contains: SUFIXO_DE_TESTE } },
          { nome: { startsWith: 'E2E ' } },
          { matricula: { startsWith: 'ZZ' } },
          { matricula: { startsWith: PREFIXO_DE_MATRICULA_DE_TESTE } },
        ],
      },
    },
  });
  await limparFalhasDeLogin(prisma);
  // Anexo órfão não cai na cascata do comunicado, e apagar o usuário só
  // anularia `enviadoPorId` — a linha ficaria para trás.
  await prisma.anexo.deleteMany({
    where: { enviadoPor: { email: { contains: SUFIXO_DE_TESTE } } },
  });
  await prisma.usuario.deleteMany({
    where: {
      OR: [
        { email: { contains: SUFIXO_DE_TESTE } },
        { nome: { startsWith: 'E2E ' } },
        // Aluno de teste pode não ter e-mail: o login dele é a matrícula.
        { matricula: { startsWith: 'ZZ' } },
        { matricula: { startsWith: PREFIXO_DE_MATRICULA_DE_TESTE } },
      ],
    },
  });
  await prisma.curso.deleteMany({ where: { sigla: { startsWith: 'ZZ' } } });
}
