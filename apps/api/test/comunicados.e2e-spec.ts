import {
  NivelObrig,
  Papel,
  Serie,
  StatusComunicado,
  Turno,
} from '@prisma/client';
import request from 'supertest';

import {
  Ambiente,
  autenticar,
  criarUsuario,
  limparDadosDeTeste,
  subirAplicacao,
} from './ambiente';

const BASE = '/api/v1/comunicados';
const PREVIA = '/api/v1/segmentos/previa';
const ANO = 2026;

const EMAIL_SA = 'e2e.com.sa@pidge.test';
const EMAIL_ADMIN = 'e2e.com.admin@pidge.test';
const EMAIL_ADMIN2 = 'e2e.com.admin2@pidge.test';
const EMAIL_GREMIO = 'e2e.com.gremio@pidge.test';
const EMAIL_ALUNO_ALVO = 'e2e.com.aluno.alvo@pidge.test';
const EMAIL_ALUNO_FORA = 'e2e.com.aluno.fora@pidge.test';

/** Janela de exibição que contém o agora, para o aluno poder ver. */
const EM_EXIBICAO = {
  inicioExibicao: new Date(Date.now() - 86_400_000).toISOString(),
  fimExibicao: new Date(Date.now() + 86_400_000).toISOString(),
};

describe('Comunicados (e2e)', () => {
  let amb: Ambiente;
  let tokenSa: string;
  let tokenAdmin: string;
  let tokenAdmin2: string;
  let tokenGremio: string;
  let tokenAlunoAlvo: string;
  let tokenAlunoFora: string;
  let cursoId: string;
  let adminId: string;

  beforeAll(async () => {
    amb = await subirAplicacao();
    await limparDadosDeTeste(amb.prisma);

    const curso = await amb.prisma.curso.create({
      data: { nome: 'E2E Curso Comunicados', sigla: 'ZZK' },
    });
    cursoId = curso.id;

    await criarUsuario(amb.prisma, EMAIL_SA, Papel.SUPER_ADMIN);
    adminId = await criarUsuario(amb.prisma, EMAIL_ADMIN, Papel.ADMIN);
    await criarUsuario(amb.prisma, EMAIL_ADMIN2, Papel.ADMIN);
    await criarUsuario(amb.prisma, EMAIL_GREMIO, Papel.GREMIO);

    // Alvo: 3º ano tarde. Fora: 1º ano manhã. Mesmo curso.
    await matricular(EMAIL_ALUNO_ALVO, 'ZZK9001', Serie.TERCEIRO, Turno.TARDE);
    await matricular(EMAIL_ALUNO_FORA, 'ZZK9002', Serie.PRIMEIRO, Turno.MANHA);

    tokenSa = await autenticar(amb.servidor, EMAIL_SA);
    tokenAdmin = await autenticar(amb.servidor, EMAIL_ADMIN);
    tokenAdmin2 = await autenticar(amb.servidor, EMAIL_ADMIN2);
    tokenGremio = await autenticar(amb.servidor, EMAIL_GREMIO);
    tokenAlunoAlvo = await autenticar(amb.servidor, EMAIL_ALUNO_ALVO);
    tokenAlunoFora = await autenticar(amb.servidor, EMAIL_ALUNO_FORA);
  });

  afterAll(async () => {
    await limparDadosDeTeste(amb.prisma);
    await amb.app.close();
  });

  afterEach(async () => {
    await amb.prisma.comunicado.deleteMany({
      where: { titulo: { startsWith: 'E2E ' } },
    });
  });

  async function matricular(
    email: string,
    matricula: string,
    serie: Serie,
    turno: Turno,
  ): Promise<string> {
    const id = await criarUsuario(amb.prisma, email, Papel.ALUNO);
    await amb.prisma.perfilAluno.create({
      data: { usuarioId: id, matricula, anoLetivo: ANO, cursoId, serie, turno },
    });
    return id;
  }

  /** Corpo mínimo válido, direcionado ao 3º ano tarde do curso de teste. */
  function corpoValido(extra: Record<string, unknown> = {}): object {
    return {
      titulo: 'E2E Comunicado',
      corpo: '## Conteúdo',
      nivel: NivelObrig.INFORMATIVO,
      ...EM_EXIBICAO,
      segmentos: [{ cursoId, serie: Serie.TERCEIRO, turno: Turno.TARDE }],
      ...extra,
    };
  }

  const criarComo = (token: string, extra: Record<string, unknown> = {}) =>
    request(amb.servidor)
      .post(BASE)
      .set('Authorization', `Bearer ${token}`)
      .send(corpoValido(extra));

  /** Publica direto no banco: a rota de publicar é da tarefa 5. */
  async function publicar(id: string): Promise<void> {
    await amb.prisma.comunicado.update({
      where: { id },
      data: { status: StatusComunicado.PUBLICADO, publicadoEm: new Date() },
    });
  }

  describe('POST /segmentos/previa', () => {
    it('recusa aluno', async () => {
      const { body } = await request(amb.servidor)
        .post(PREVIA)
        .set('Authorization', `Bearer ${tokenAlunoAlvo}`)
        .send({ segmentos: [{}] })
        .expect(403);

      expect(body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
    });

    it('conta o curso de teste inteiro', async () => {
      const { body } = await request(amb.servidor)
        .post(PREVIA)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ segmentos: [{ cursoId }] })
        .expect(200);

      expect(body.anoLetivo).toBe(ANO);
      expect(body.totalAlunos).toBe(2);
      expect(body.quebraPorCurso).toEqual([
        { cursoId, nome: 'E2E Curso Comunicados', sigla: 'ZZK', totalAlunos: 2 },
      ]);
    });

    it('escola inteira é um segmento com tudo nulo e alcança o seed também', async () => {
      const { body } = await request(amb.servidor)
        .post(PREVIA)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ segmentos: [{ cursoId: null, serie: null, turno: null }] })
        .expect(200);

      // 30 do seed + 2 do teste.
      expect(body.totalAlunos).toBe(32);
      expect(body.quebraPorCurso.length).toBeGreaterThanOrEqual(4);
    });

    it('recorta por série e turno', async () => {
      const { body } = await request(amb.servidor)
        .post(PREVIA)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({
          segmentos: [
            { cursoId, serie: Serie.TERCEIRO, turno: Turno.TARDE },
          ],
        })
        .expect(200);

      expect(body.totalAlunos).toBe(1);
    });

    it('devolve zero para segmentação que não atinge ninguém', async () => {
      const { body } = await request(amb.servidor)
        .post(PREVIA)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({
          segmentos: [{ cursoId, serie: Serie.SEGUNDO, turno: Turno.NOITE }],
        })
        .expect(200);

      expect(body.totalAlunos).toBe(0);
      expect(body.quebraPorCurso).toEqual([]);
    });

    it('exige pelo menos um segmento', async () => {
      await request(amb.servidor)
        .post(PREVIA)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ segmentos: [] })
        .expect(400);
    });
  });

  describe('POST /comunicados', () => {
    it('recusa aluno', async () => {
      await criarComo(tokenAlunoAlvo).expect(403);
    });

    it('nasce em RASCUNHO, no ano corrente e com o autor logado', async () => {
      const { body } = await criarComo(tokenAdmin).expect(201);

      expect(body.status).toBe(StatusComunicado.RASCUNHO);
      expect(body.anoLetivo).toBe(ANO);
      expect(body.autor.email).toBe(EMAIL_ADMIN);
      expect(body.publicadoEm).toBeNull();
      expect(body.segmentos).toHaveLength(1);
      expect(body.segmentos[0].curso.sigla).toBe('ZZK');
    });

    it('grêmio também cria, e também em RASCUNHO', async () => {
      const { body } = await criarComo(tokenGremio).expect(201);
      expect(body.status).toBe(StatusComunicado.RASCUNHO);
    });

    it('aceita segmento de escola inteira', async () => {
      const { body } = await criarComo(tokenAdmin, {
        segmentos: [{ cursoId: null, serie: null, turno: null }],
      }).expect(201);

      expect(body.segmentos[0]).toMatchObject({
        cursoId: null,
        serie: null,
        turno: null,
        curso: null,
      });
    });

    describe('validações da seção 5.4.1', () => {
      it('1. fimExibicao tem de ser depois de inicioExibicao', async () => {
        const { body } = await criarComo(tokenAdmin, {
          inicioExibicao: EM_EXIBICAO.fimExibicao,
          fimExibicao: EM_EXIBICAO.inicioExibicao,
        }).expect(422);

        expect(body).toMatchObject({ codigo: 'JANELA_INVALIDA' });
      });

      it('2. fimEvento tem de ser depois de inicioEvento', async () => {
        const { body } = await criarComo(tokenAdmin, {
          inicioEvento: new Date(Date.now() + 3600_000).toISOString(),
          fimEvento: new Date(Date.now() + 1800_000).toISOString(),
        }).expect(422);

        expect(body).toMatchObject({ codigo: 'JANELA_INVALIDA' });
      });

      it('3. o evento tem de caber na janela de exibição', async () => {
        const { body } = await criarComo(tokenAdmin, {
          inicioEvento: new Date(Date.now() + 10 * 86_400_000).toISOString(),
          fimEvento: new Date(Date.now() + 11 * 86_400_000).toISOString(),
        }).expect(422);

        expect(body).toMatchObject({ codigo: 'JANELA_INVALIDA' });
        expect(body.detalhes).toHaveProperty('exibicao');
      });

      it('4. OBRIGATORIO exige data de evento', async () => {
        const { body } = await criarComo(tokenAdmin, {
          nivel: NivelObrig.OBRIGATORIO,
        }).expect(422);

        expect(body).toMatchObject({ codigo: 'JANELA_INVALIDA' });
      });

      it('4. OBRIGATORIO com evento dentro da janela passa', async () => {
        const { body } = await criarComo(tokenAdmin, {
          nivel: NivelObrig.OBRIGATORIO,
          inicioEvento: new Date(Date.now() + 3600_000).toISOString(),
          fimEvento: new Date(Date.now() + 7200_000).toISOString(),
        }).expect(201);

        expect(body.nivel).toBe(NivelObrig.OBRIGATORIO);
      });

      it('5. segmentação sem nenhum aluno é SEGMENTO_VAZIO', async () => {
        const { body } = await criarComo(tokenAdmin, {
          segmentos: [{ cursoId, serie: Serie.SEGUNDO, turno: Turno.NOITE }],
        }).expect(422);

        expect(body).toMatchObject({
          codigo: 'SEGMENTO_VAZIO',
          detalhes: { anoLetivo: ANO },
        });
      });

      it('fim de evento sem início é recusado', async () => {
        await criarComo(tokenAdmin, {
          fimEvento: new Date(Date.now() + 3600_000).toISOString(),
        }).expect(422);
      });
    });

    it('recusa anexo inexistente', async () => {
      const { body } = await criarComo(tokenAdmin, {
        anexosIds: ['00000000-0000-4000-8000-000000000000'],
      }).expect(422);

      expect(body).toMatchObject({ codigo: 'ANEXO_INVALIDO' });
    });

    it('vincula anexo órfão', async () => {
      const anexo = await amb.prisma.anexo.create({
        data: {
          url: 'https://exemplo.invalid/a.pdf',
          nomeArquivo: 'a.pdf',
          mimeType: 'application/pdf',
          tamanhoBytes: 10,
        },
      });

      const { body } = await criarComo(tokenAdmin, {
        anexosIds: [anexo.id],
      }).expect(201);

      expect(body.anexos).toHaveLength(1);
      expect(body.anexos[0].nomeArquivo).toBe('a.pdf');
    });
  });

  describe('GET /comunicados — escopo por papel', () => {
    it('devolve o envelope paginado da seção 4', async () => {
      const { body } = await request(amb.servidor)
        .get(BASE)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(200);

      expect(body).toHaveProperty('dados');
      expect(body.meta).toMatchObject({ page: 1, limite: 20 });
    });

    it('gestão vê rascunho de terceiro', async () => {
      await criarComo(tokenAdmin).expect(201);

      const { body } = await request(amb.servidor)
        .get(BASE)
        .set('Authorization', `Bearer ${tokenAdmin2}`)
        .query({ busca: 'E2E Comunicado' })
        .expect(200);

      expect(body.meta.total).toBe(1);
    });

    it('aluno não vê rascunho', async () => {
      await criarComo(tokenAdmin).expect(201);

      const { body } = await request(amb.servidor)
        .get(BASE)
        .set('Authorization', `Bearer ${tokenAlunoAlvo}`)
        .query({ busca: 'E2E Comunicado' })
        .expect(200);

      expect(body.meta.total).toBe(0);
    });

    it('aluno do segmento vê o publicado; aluno de fora não', async () => {
      const criado = await criarComo(tokenAdmin).expect(201);
      await publicar(criado.body.id as string);

      const doAlvo = await request(amb.servidor)
        .get(BASE)
        .set('Authorization', `Bearer ${tokenAlunoAlvo}`)
        .query({ busca: 'E2E Comunicado' })
        .expect(200);
      expect(doAlvo.body.meta.total).toBe(1);

      const deFora = await request(amb.servidor)
        .get(BASE)
        .set('Authorization', `Bearer ${tokenAlunoFora}`)
        .query({ busca: 'E2E Comunicado' })
        .expect(200);
      expect(deFora.body.meta.total).toBe(0);
    });

    it('aluno não vê publicado fora da janela de exibição', async () => {
      const criado = await criarComo(tokenAdmin).expect(201);
      const id = criado.body.id as string;
      await publicar(id);
      await amb.prisma.comunicado.update({
        where: { id },
        data: {
          inicioExibicao: new Date(Date.now() - 10 * 86_400_000),
          fimExibicao: new Date(Date.now() - 9 * 86_400_000),
        },
      });

      const { body } = await request(amb.servidor)
        .get(BASE)
        .set('Authorization', `Bearer ${tokenAlunoAlvo}`)
        .query({ busca: 'E2E Comunicado' })
        .expect(200);

      expect(body.meta.total).toBe(0);
    });

    it('escola inteira alcança o aluno de fora também', async () => {
      const criado = await criarComo(tokenAdmin, {
        segmentos: [{ cursoId: null, serie: null, turno: null }],
      }).expect(201);
      await publicar(criado.body.id as string);

      const { body } = await request(amb.servidor)
        .get(BASE)
        .set('Authorization', `Bearer ${tokenAlunoFora}`)
        .query({ busca: 'E2E Comunicado' })
        .expect(200);

      expect(body.meta.total).toBe(1);
    });

    it('/meus filtra pelo autor logado', async () => {
      await criarComo(tokenAdmin).expect(201);
      await criarComo(tokenGremio, { titulo: 'E2E Do Gremio' }).expect(201);

      const { body } = await request(amb.servidor)
        .get(`${BASE}/meus`)
        .set('Authorization', `Bearer ${tokenGremio}`)
        .expect(200);

      expect(body.meta.total).toBe(1);
      expect(body.dados[0].titulo).toBe('E2E Do Gremio');
    });

    it('filtra por nível e por autor', async () => {
      await criarComo(tokenAdmin).expect(201);

      const porNivel = await request(amb.servidor)
        .get(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .query({ nivel: NivelObrig.OBRIGATORIO, busca: 'E2E' })
        .expect(200);
      expect(porNivel.body.meta.total).toBe(0);

      const porAutor = await request(amb.servidor)
        .get(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .query({ autorId: adminId, busca: 'E2E' })
        .expect(200);
      expect(porAutor.body.meta.total).toBe(1);
    });

    it('filtro de curso casa também com segmento de escola inteira', async () => {
      await criarComo(tokenAdmin, {
        segmentos: [{ cursoId: null, serie: null, turno: null }],
      }).expect(201);

      const { body } = await request(amb.servidor)
        .get(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .query({ cursoId, busca: 'E2E' })
        .expect(200);

      expect(body.meta.total).toBe(1);
    });
  });

  describe('GET /comunicados/:id', () => {
    it('404 para id inexistente', async () => {
      const { body } = await request(amb.servidor)
        .get(`${BASE}/00000000-0000-4000-8000-000000000000`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(404);

      expect(body).toMatchObject({ codigo: 'COMUNICADO_NAO_ENCONTRADO' });
    });

    it('aluno de fora do público recebe SEM_PERMISSAO', async () => {
      const criado = await criarComo(tokenAdmin).expect(201);
      await publicar(criado.body.id as string);

      const { body } = await request(amb.servidor)
        .get(`${BASE}/${criado.body.id as string}`)
        .set('Authorization', `Bearer ${tokenAlunoFora}`)
        .expect(403);

      expect(body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
    });

    it('aluno não abre rascunho nem sendo do público', async () => {
      const criado = await criarComo(tokenAdmin).expect(201);

      await request(amb.servidor)
        .get(`${BASE}/${criado.body.id as string}`)
        .set('Authorization', `Bearer ${tokenAlunoAlvo}`)
        .expect(403);
    });

    it('aluno do público abre o publicado', async () => {
      const criado = await criarComo(tokenAdmin).expect(201);
      await publicar(criado.body.id as string);

      const { body } = await request(amb.servidor)
        .get(`${BASE}/${criado.body.id as string}`)
        .set('Authorization', `Bearer ${tokenAlunoAlvo}`)
        .expect(200);

      expect(body.corpo).toBe('## Conteúdo');
    });
  });

  describe('PATCH /comunicados/:id', () => {
    it('outro admin recebe NAO_E_AUTOR', async () => {
      const criado = await criarComo(tokenAdmin).expect(201);

      const { body } = await request(amb.servidor)
        .patch(`${BASE}/${criado.body.id as string}`)
        .set('Authorization', `Bearer ${tokenAdmin2}`)
        .send({ titulo: 'E2E Invadido' })
        .expect(403);

      expect(body).toMatchObject({ codigo: 'NAO_E_AUTOR' });
    });

    it('Super Admin edita comunicado de terceiro', async () => {
      const criado = await criarComo(tokenAdmin).expect(201);

      const { body } = await request(amb.servidor)
        .patch(`${BASE}/${criado.body.id as string}`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({ titulo: 'E2E Editado pelo SA' })
        .expect(200);

      expect(body.titulo).toBe('E2E Editado pelo SA');
    });

    it('substitui a segmentação por completo', async () => {
      const criado = await criarComo(tokenAdmin).expect(201);

      const { body } = await request(amb.servidor)
        .patch(`${BASE}/${criado.body.id as string}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ segmentos: [{ cursoId: null, serie: null, turno: null }] })
        .expect(200);

      expect(body.segmentos).toHaveLength(1);
      expect(body.segmentos[0].cursoId).toBeNull();
    });

    it('editar AUTORIZADO devolve para RASCUNHO (§5.6)', async () => {
      const criado = await criarComo(tokenGremio).expect(201);
      const id = criado.body.id as string;
      await amb.prisma.comunicado.update({
        where: { id },
        data: { status: StatusComunicado.AUTORIZADO },
      });

      const { body } = await request(amb.servidor)
        .patch(`${BASE}/${id}`)
        .set('Authorization', `Bearer ${tokenGremio}`)
        .send({ titulo: 'E2E Texto trocado' })
        .expect(200);

      expect(body.status).toBe(StatusComunicado.RASCUNHO);
    });

    it('recusa editar em AGUARDANDO_AUTORIZACAO', async () => {
      const criado = await criarComo(tokenGremio).expect(201);
      const id = criado.body.id as string;
      await amb.prisma.comunicado.update({
        where: { id },
        data: { status: StatusComunicado.AGUARDANDO_AUTORIZACAO },
      });

      const { body } = await request(amb.servidor)
        .patch(`${BASE}/${id}`)
        .set('Authorization', `Bearer ${tokenGremio}`)
        .send({ titulo: 'E2E Nao pode' })
        .expect(409);

      expect(body).toMatchObject({ codigo: 'TRANSICAO_INVALIDA' });
    });

    it('recusa editar em ARQUIVADO', async () => {
      const criado = await criarComo(tokenAdmin).expect(201);
      const id = criado.body.id as string;
      await amb.prisma.comunicado.update({
        where: { id },
        data: { status: StatusComunicado.ARQUIVADO },
      });

      await request(amb.servidor)
        .patch(`${BASE}/${id}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ titulo: 'E2E Nao pode' })
        .expect(409);
    });

    it('revalida a janela contra os valores já gravados', async () => {
      const criado = await criarComo(tokenAdmin, {
        inicioEvento: new Date(Date.now() + 3600_000).toISOString(),
        fimEvento: new Date(Date.now() + 7200_000).toISOString(),
      }).expect(201);

      // Encurtar só a exibição joga o evento para fora dela.
      const { body } = await request(amb.servidor)
        .patch(`${BASE}/${criado.body.id as string}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ fimExibicao: new Date(Date.now() + 600_000).toISOString() })
        .expect(422);

      expect(body).toMatchObject({ codigo: 'JANELA_INVALIDA' });
    });

    it('recusa nova segmentação vazia', async () => {
      const criado = await criarComo(tokenAdmin).expect(201);

      await request(amb.servidor)
        .patch(`${BASE}/${criado.body.id as string}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({
          segmentos: [{ cursoId, serie: Serie.SEGUNDO, turno: Turno.NOITE }],
        })
        .expect(422);
    });
  });

  describe('DELETE /comunicados/:id', () => {
    it('faz soft delete e some das listagens', async () => {
      const criado = await criarComo(tokenAdmin).expect(201);
      const id = criado.body.id as string;

      await request(amb.servidor)
        .delete(`${BASE}/${id}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(204);

      const registro = await amb.prisma.comunicado.findUnique({ where: { id } });
      expect(registro).not.toBeNull();
      expect(registro?.deletadoEm).not.toBeNull();

      await request(amb.servidor)
        .get(`${BASE}/${id}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(404);
    });

    it('outro admin não exclui', async () => {
      const criado = await criarComo(tokenAdmin).expect(201);

      await request(amb.servidor)
        .delete(`${BASE}/${criado.body.id as string}`)
        .set('Authorization', `Bearer ${tokenAdmin2}`)
        .expect(403);
    });
  });

  describe('POST /comunicados/:id/duplicar', () => {
    it('cria rascunho novo, do usuário que duplicou, copiando os segmentos', async () => {
      const criado = await criarComo(tokenAdmin).expect(201);
      const id = criado.body.id as string;
      await publicar(id);

      const { body } = await request(amb.servidor)
        .post(`${BASE}/${id}/duplicar`)
        .set('Authorization', `Bearer ${tokenGremio}`)
        .expect(201);

      expect(body.id).not.toBe(id);
      expect(body.titulo).toBe('E2E Comunicado (cópia)');
      expect(body.status).toBe(StatusComunicado.RASCUNHO);
      expect(body.publicadoEm).toBeNull();
      expect(body.autor.email).toBe(EMAIL_GREMIO);
      expect(body.segmentos).toHaveLength(1);
      expect(body.segmentos[0].curso.sigla).toBe('ZZK');
    });
  });
});
