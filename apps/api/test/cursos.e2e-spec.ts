import { Papel, Serie, Turno } from '@prisma/client';
import request from 'supertest';

import {
  Ambiente,
  autenticar,
  criarUsuario,
  limparDadosDeTeste,
  subirAplicacao,
} from './ambiente';

const BASE = '/api/v1/cursos';
const EMAIL_SA = 'e2e.cursos.sa@pidge.test';
const EMAIL_ADMIN = 'e2e.cursos.admin@pidge.test';

describe('Cursos (e2e)', () => {
  let amb: Ambiente;
  let tokenSa: string;
  let tokenAdmin: string;

  beforeAll(async () => {
    amb = await subirAplicacao();
    await limparDadosDeTeste(amb.prisma);

    await criarUsuario(amb.prisma, EMAIL_SA, Papel.SUPER_ADMIN);
    await criarUsuario(amb.prisma, EMAIL_ADMIN, Papel.ADMIN);

    tokenSa = await autenticar(amb.servidor, EMAIL_SA);
    tokenAdmin = await autenticar(amb.servidor, EMAIL_ADMIN);
  });

  afterAll(async () => {
    await limparDadosDeTeste(amb.prisma);
    await amb.app.close();
  });

  afterEach(async () => {
    await amb.prisma.curso.deleteMany({ where: { sigla: { startsWith: 'ZZ' } } });
  });

  describe('GET /cursos', () => {
    it('exige autenticação', async () => {
      await request(amb.servidor).get(BASE).expect(401);
    });

    it('está aberto a qualquer papel autenticado', async () => {
      const { body } = await request(amb.servidor)
        .get(BASE)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(200);

      expect(Array.isArray(body)).toBe(true);
      expect(body.length).toBeGreaterThan(0);
    });

    it('devolve apenas cursos ativos', async () => {
      const curso = await amb.prisma.curso.create({
        data: { nome: 'E2E Curso Inativo', sigla: 'ZZI', ativo: false },
      });

      const { body } = await request(amb.servidor)
        .get(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(200);

      expect(body.map((c: { id: string }) => c.id)).not.toContain(curso.id);
    });
  });

  describe('POST /cursos', () => {
    it('recusa quem não é Super Admin', async () => {
      const { body } = await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ nome: 'E2E Curso', sigla: 'ZZA' })
        .expect(403);

      expect(body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
    });

    it('cria e normaliza a sigla para maiúsculas', async () => {
      const { body } = await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({ nome: '  E2E Curso Novo  ', sigla: 'zzb' })
        .expect(201);

      expect(body).toMatchObject({
        nome: 'E2E Curso Novo',
        sigla: 'ZZB',
        ativo: true,
      });
    });

    it('recusa sigla repetida', async () => {
      await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({ nome: 'E2E Primeiro', sigla: 'ZZC' })
        .expect(201);

      const { body } = await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({ nome: 'E2E Segundo', sigla: 'ZZC' })
        .expect(409);

      expect(body).toMatchObject({
        codigo: 'CURSO_DUPLICADO',
        detalhes: { campo: 'sigla' },
      });
    });

    it('recusa corpo inválido', async () => {
      await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({ nome: '', sigla: 'Z' })
        .expect(400);
    });
  });

  describe('PATCH /cursos/:id', () => {
    it('atualiza nome e status', async () => {
      const curso = await amb.prisma.curso.create({
        data: { nome: 'E2E Antes', sigla: 'ZZD' },
      });

      const { body } = await request(amb.servidor)
        .patch(`${BASE}/${curso.id}`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({ nome: 'E2E Depois', ativo: false })
        .expect(200);

      expect(body).toMatchObject({ nome: 'E2E Depois', ativo: false });
    });

    it('devolve 404 para curso inexistente', async () => {
      const { body } = await request(amb.servidor)
        .patch(`${BASE}/00000000-0000-4000-8000-000000000000`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({ nome: 'E2E X' })
        .expect(404);

      expect(body).toMatchObject({ codigo: 'CURSO_NAO_ENCONTRADO' });
    });
  });

  describe('DELETE /cursos/:id', () => {
    it('exclui curso sem alunos', async () => {
      const curso = await amb.prisma.curso.create({
        data: { nome: 'E2E Vazio', sigla: 'ZZE' },
      });

      await request(amb.servidor)
        .delete(`${BASE}/${curso.id}`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(204);

      expect(
        await amb.prisma.curso.findUnique({ where: { id: curso.id } }),
      ).toBeNull();
    });

    it('bloqueia com 409 quando há alunos vinculados', async () => {
      const curso = await amb.prisma.curso.create({
        data: { nome: 'E2E Com Aluno', sigla: 'ZZF' },
      });
      const alunoId = await criarUsuario(
        amb.prisma,
        'e2e.cursos.aluno@pidge.test',
        Papel.ALUNO,
      );
      await amb.prisma.perfilAluno.create({
        data: {
          usuarioId: alunoId,
          matricula: 'ZZ9001',
          anoLetivo: 2026,
          cursoId: curso.id,
          serie: Serie.PRIMEIRO,
          turno: Turno.MANHA,
        },
      });

      const { body } = await request(amb.servidor)
        .delete(`${BASE}/${curso.id}`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(409);

      expect(body).toMatchObject({
        codigo: 'CURSO_COM_ALUNOS',
        detalhes: { alunosVinculados: 1 },
      });

      // O curso continua lá.
      expect(
        await amb.prisma.curso.findUnique({ where: { id: curso.id } }),
      ).not.toBeNull();

      await amb.prisma.usuario.delete({ where: { id: alunoId } });
    });
  });
});
