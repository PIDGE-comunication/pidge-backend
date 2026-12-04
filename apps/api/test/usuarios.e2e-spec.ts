import { Papel, Serie, Turno } from '@prisma/client';
import ExcelJS from 'exceljs';
import request from 'supertest';

import {
  Ambiente,
  autenticar,
  criarUsuario,
  limparDadosDeTeste,
  limparFalhasDeLogin,
  SENHA_DE_TESTE,
  subirAplicacao,
} from './ambiente';

const BASE = '/api/v1/usuarios';
const EMAIL_SA = 'e2e.usuarios.sa@pidge.test';
const EMAIL_ADMIN = 'e2e.usuarios.admin@pidge.test';
const ANO = 2026;

describe('Usuários (e2e)', () => {
  let amb: Ambiente;
  let tokenSa: string;
  let tokenAdmin: string;
  let cursoId: string;

  beforeAll(async () => {
    amb = await subirAplicacao();
    await limparDadosDeTeste(amb.prisma);

    await criarUsuario(amb.prisma, EMAIL_SA, Papel.SUPER_ADMIN);
    await criarUsuario(amb.prisma, EMAIL_ADMIN, Papel.ADMIN);

    tokenSa = await autenticar(amb.servidor, EMAIL_SA);
    tokenAdmin = await autenticar(amb.servidor, EMAIL_ADMIN);

    const curso = await amb.prisma.curso.create({
      data: { nome: 'E2E Curso Usuarios', sigla: 'ZZU' },
    });
    cursoId = curso.id;
  });

  afterAll(async () => {
    await limparDadosDeTeste(amb.prisma);
    await amb.app.close();
  });

  /**
   * Remove o que cada teste criou, preservando os dois usuários fixos.
   * Aluno de teste pode não ter e-mail, então a matrícula também é varrida.
   */
  async function limparCriados(): Promise<void> {
    await limparFalhasDeLogin(amb.prisma);
    await amb.prisma.usuario.deleteMany({
      where: {
        OR: [
          { email: { contains: '@pidge.test' } },
          { matricula: { startsWith: 'ZZ' } },
        ],
        NOT: { email: { in: [EMAIL_SA, EMAIL_ADMIN] } },
      },
    });
  }

  afterEach(limparCriados);

  const comoSa = (): request.Test =>
    request(amb.servidor).get(BASE).set('Authorization', `Bearer ${tokenSa}`);

  describe('permissões', () => {
    it('exige autenticação', async () => {
      await request(amb.servidor).get(BASE).expect(401);
    });

    it('recusa quem não é Super Admin', async () => {
      const { body } = await request(amb.servidor)
        .get(BASE)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(403);

      expect(body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
    });
  });

  describe('GET /usuarios', () => {
    it('devolve o envelope paginado da seção 4', async () => {
      const { body } = await comoSa().expect(200);

      expect(body).toHaveProperty('dados');
      expect(body.meta).toMatchObject({ page: 1, limite: 20 });
      expect(body.meta.total).toBeGreaterThan(0);
      expect(body.meta.totalPaginas).toBeGreaterThan(0);
    });

    it('nunca expõe o hash da senha', async () => {
      const { body } = await comoSa().expect(200);

      expect(JSON.stringify(body)).not.toContain('senhaHash');
      expect(JSON.stringify(body)).not.toContain('$argon2');
    });

    it('recusa limite acima do teto de 100', async () => {
      await comoSa().query({ limite: 500 }).expect(400);
    });

    it('filtra por papel', async () => {
      const { body } = await comoSa().query({ papel: Papel.ALUNO }).expect(200);

      const papeis: string[] = body.dados.map(
        (u: { papel: string }) => u.papel,
      );
      expect(new Set(papeis)).toEqual(new Set([Papel.ALUNO]));
    });

    it('busca por nome, e-mail ou matrícula', async () => {
      const { body } = await comoSa().query({ busca: '20260002' }).expect(200);

      expect(body.meta.total).toBe(1);
      expect(body.dados[0].matricula).toBe('20260002');
    });

    it('traz só a enturmação mais recente de cada aluno', async () => {
      const { body } = await comoSa()
        .query({ papel: Papel.ALUNO, limite: 1 })
        .expect(200);

      expect(body.dados[0]).toHaveProperty('perfilAluno');
      expect(body.dados[0]).not.toHaveProperty('perfisAluno');
    });
  });

  describe('POST /usuarios', () => {
    it('cria gestor e devolve a senha provisória', async () => {
      const { body } = await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({
          nome: 'E2E Gestor',
          email: 'e2e.novo.gestor@pidge.test',
          papel: Papel.ADMIN,
        })
        .expect(201);

      expect(body.senhaProvisoria).toEqual(expect.any(String));
      expect(body.usuario.precisaTrocarSenha).toBe(true);
      expect(body.usuario.perfisAluno).toEqual([]);

      // A senha devolvida realmente funciona.
      const login = await request(amb.servidor)
        .post('/api/v1/auth/login')
        .send({
          identificador: 'e2e.novo.gestor@pidge.test',
          senha: body.senhaProvisoria,
        })
        .expect(200);

      expect(login.body.trocaSenhaObrigatoria).toBe(true);
    });

    it('recusa matrícula que não tem exatamente 8 dígitos', async () => {
      for (const matricula of ['2026001', '202600001', '2026A001']) {
        const { body } = await request(amb.servidor)
          .post(BASE)
          .set('Authorization', `Bearer ${tokenSa}`)
          .send({
            nome: 'E2E Aluno RM Errado',
            papel: Papel.ALUNO,
            matricula,
            cursoId,
            serie: Serie.PRIMEIRO,
            turno: Turno.MANHA,
            anoLetivo: ANO,
          })
          .expect(400);

        expect(body.detalhes.campos.matricula).toEqual([
          'A matrícula (RM) tem 8 dígitos, só números. Ex.: 20240018.',
        ]);
      }
    });

    it('cria aluno com matrícula na conta e enturmação no ano', async () => {
      const { body } = await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({
          nome: 'E2E Aluno',
          email: 'e2e.novo.aluno@pidge.test',
          papel: Papel.ALUNO,
          matricula: '99997001',
          cursoId,
          serie: Serie.SEGUNDO,
          turno: Turno.TARDE,
          anoLetivo: ANO,
        })
        .expect(201);

      expect(body.usuario.matricula).toBe('99997001');
      expect(body.usuario.perfisAluno).toHaveLength(1);
      expect(body.usuario.perfisAluno[0]).toMatchObject({
        anoLetivo: ANO,
        serie: Serie.SEGUNDO,
        turno: Turno.TARDE,
        curso: { sigla: 'ZZU' },
      });
    });

    it('cria aluno sem e-mail: o login dele é a matrícula', async () => {
      const { body } = await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({
          nome: 'E2E Aluno Sem Email',
          papel: Papel.ALUNO,
          matricula: '99997003',
          cursoId,
          serie: Serie.PRIMEIRO,
          turno: Turno.MANHA,
          anoLetivo: ANO,
        })
        .expect(201);

      expect(body.usuario.email).toBeNull();
      expect(body.usuario.matricula).toBe('99997003');

      const login = await request(amb.servidor)
        .post('/api/v1/auth/login')
        .send({ identificador: '99997003', senha: body.senhaProvisoria })
        .expect(200);

      expect(login.body.usuario.nome).toBe('E2E Aluno Sem Email');

      // Sem @pidge.test no e-mail, a limpeza por e-mail não pega esta conta.
      await amb.prisma.usuario.delete({
        where: { id: body.usuario.id as string },
      });
    });

    it('gestão continua exigindo e-mail', async () => {
      await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({ nome: 'E2E Gestor Sem Email', papel: Papel.ADMIN })
        .expect(400);
    });

    it('exige os dados de matrícula quando o papel é ALUNO', async () => {
      const { body } = await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({
          nome: 'E2E Incompleto',
          email: 'e2e.incompleto@pidge.test',
          papel: Papel.ALUNO,
        })
        .expect(400);

      expect(body.detalhes.mensagens.length).toBeGreaterThan(0);
    });

    it('recusa e-mail repetido', async () => {
      const { body } = await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({ nome: 'E2E Duplicado', email: EMAIL_ADMIN, papel: Papel.ADMIN })
        .expect(409);

      expect(body).toMatchObject({ codigo: 'EMAIL_EM_USO' });
    });

    it('recusa matrícula que já pertence a outra pessoa', async () => {
      const { body } = await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({
          nome: 'E2E Matricula Repetida',
          email: 'e2e.matricula@pidge.test',
          papel: Papel.ALUNO,
          matricula: '20260002',
          cursoId,
          serie: Serie.PRIMEIRO,
          turno: Turno.MANHA,
          anoLetivo: ANO,
        })
        .expect(409);

      expect(body).toMatchObject({ codigo: 'MATRICULA_EM_USO' });
    });

    it('recusa curso inexistente', async () => {
      const { body } = await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({
          nome: 'E2E Curso Errado',
          email: 'e2e.curso.errado@pidge.test',
          papel: Papel.ALUNO,
          matricula: '99997002',
          cursoId: '00000000-0000-4000-8000-000000000000',
          serie: Serie.PRIMEIRO,
          turno: Turno.MANHA,
          anoLetivo: ANO,
        })
        .expect(404);

      expect(body).toMatchObject({ codigo: 'CURSO_NAO_ENCONTRADO' });
    });
  });

  describe('GET /usuarios/:id', () => {
    it('devolve 404 para id inexistente', async () => {
      const { body } = await request(amb.servidor)
        .get(`${BASE}/00000000-0000-4000-8000-000000000000`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(404);

      expect(body).toMatchObject({ codigo: 'USUARIO_NAO_ENCONTRADO' });
    });

    it('recusa id que não é uuid', async () => {
      await request(amb.servidor)
        .get(`${BASE}/nao-e-uuid`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(400);
    });
  });

  describe('PATCH /usuarios/:id/credenciais', () => {
    it('troca o e-mail e derruba as sessões abertas', async () => {
      const id = await criarUsuario(
        amb.prisma,
        'e2e.credenciais@pidge.test',
        Papel.ADMIN,
      );
      await autenticar(amb.servidor, 'e2e.credenciais@pidge.test');

      const { body } = await request(amb.servidor)
        .patch(`${BASE}/${id}/credenciais`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({ email: 'e2e.credenciais.novo@pidge.test' })
        .expect(200);

      expect(body.usuario.email).toBe('e2e.credenciais.novo@pidge.test');
      expect(body.sessoesEncerradas).toBe(1);
    });

    it('recusa matrícula nova fora do formato de 8 dígitos', async () => {
      const id = await criarUsuario(
        amb.prisma,
        'e2e.credenciais.rm@pidge.test',
        Papel.ALUNO,
        '99997010',
      );

      const { body } = await request(amb.servidor)
        .patch(`${BASE}/${id}/credenciais`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({ matricula: '9999701' })
        .expect(400);

      expect(body.detalhes.campos.matricula).toBeDefined();
    });
  });

  describe('POST /usuarios/:id/resetar-senha', () => {
    it('gera senha nova, exige troca e invalida a antiga', async () => {
      const id = await criarUsuario(
        amb.prisma,
        'e2e.reset@pidge.test',
        Papel.ADMIN,
      );

      const { body } = await request(amb.servidor)
        .post(`${BASE}/${id}/resetar-senha`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(200);

      await request(amb.servidor)
        .post('/api/v1/auth/login')
        .send({ identificador: 'e2e.reset@pidge.test', senha: SENHA_DE_TESTE })
        .expect(401);

      const login = await request(amb.servidor)
        .post('/api/v1/auth/login')
        .send({ identificador: 'e2e.reset@pidge.test', senha: body.senhaProvisoria })
        .expect(200);

      expect(login.body.trocaSenhaObrigatoria).toBe(true);
    });
  });

  describe('PATCH /usuarios/:id/status', () => {
    it('desativar bloqueia o login com CONTA_DESATIVADA', async () => {
      const id = await criarUsuario(
        amb.prisma,
        'e2e.status@pidge.test',
        Papel.ADMIN,
      );

      await request(amb.servidor)
        .patch(`${BASE}/${id}/status`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({ ativo: false })
        .expect(200);

      const { body } = await request(amb.servidor)
        .post('/api/v1/auth/login')
        .send({ identificador: 'e2e.status@pidge.test', senha: SENHA_DE_TESTE })
        .expect(403);

      expect(body).toMatchObject({ codigo: 'CONTA_DESATIVADA' });
    });

    it('desativar corta o acesso de quem já estava logado', async () => {
      const id = await criarUsuario(
        amb.prisma,
        'e2e.corte@pidge.test',
        Papel.ADMIN,
      );
      const token = await autenticar(amb.servidor, 'e2e.corte@pidge.test');

      await request(amb.servidor)
        .get('/api/v1/auth/eu')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      await request(amb.servidor)
        .patch(`${BASE}/${id}/status`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({ ativo: false })
        .expect(200);

      // O access token ainda é válido, mas o guard relê o usuário no banco.
      await request(amb.servidor)
        .get('/api/v1/auth/eu')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
    });
  });

  describe('DELETE /usuarios/:id', () => {
    it('faz soft delete e anonimiza o e-mail', async () => {
      const id = await criarUsuario(
        amb.prisma,
        'e2e.excluido@pidge.test',
        Papel.ADMIN,
      );

      await request(amb.servidor)
        .delete(`${BASE}/${id}`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(204);

      const registro = await amb.prisma.usuario.findUnique({ where: { id } });
      expect(registro).not.toBeNull();
      expect(registro?.deletadoEm).not.toBeNull();
      expect(registro?.ativo).toBe(false);
      expect(registro?.email).toBe(`excluido-${id}@removido.invalid`);

      // Some da listagem e do detalhe.
      await request(amb.servidor)
        .get(`${BASE}/${id}`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(404);

      // E o e-mail antigo fica livre para reuso.
      await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({
          nome: 'E2E Reuso',
          email: 'e2e.excluido@pidge.test',
          papel: Papel.ADMIN,
        })
        .expect(201);

      await amb.prisma.usuario.delete({ where: { id } });
    });
  });

  describe('GET /usuarios/:id/agenda', () => {
    it('devolve envelope paginado vazio enquanto não há fan-out', async () => {
      const aluno = await amb.prisma.usuario.findFirstOrThrow({
        where: { papel: Papel.ALUNO, deletadoEm: null },
      });

      const { body } = await request(amb.servidor)
        .get(`${BASE}/${aluno.id}/agenda`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(200);

      expect(body.dados).toEqual([]);
      expect(body.meta.total).toBe(0);
    });
  });

  describe('GET /usuarios/importar/modelo', () => {
    it('devolve o CSV modelo como anexo', async () => {
      const resposta = await request(amb.servidor)
        .get(`${BASE}/importar/modelo`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(200);

      expect(resposta.headers['content-type']).toContain('text/csv');
      expect(resposta.headers['content-disposition']).toContain(
        'modelo-importacao.csv',
      );
      expect(resposta.text.split('\n')[0]).toBe(
        'nome,email,papel,matricula,curso,serie,turno,anoLetivo',
      );
      // Os exemplos do modelo também seguem o formato da RM.
      for (const linha of resposta.text.split('\n').slice(1)) {
        const matricula = linha.split(',')[3];
        if (matricula !== '') expect(matricula).toMatch(/^\d{8}$/);
      }
    });
  });

  describe('POST /usuarios/importar', () => {
    const cabecalho = 'nome,email,papel,matricula,curso,serie,turno,anoLetivo';

    it('exige o arquivo', async () => {
      const { body } = await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(422);

      expect(body).toMatchObject({ codigo: 'PLANILHA_INVALIDA' });
    });

    it('recusa formato não suportado', async () => {
      await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .attach('arquivo', Buffer.from('x'), 'alunos.pdf')
        .expect(422);
    });

    it('importa um CSV válido', async () => {
      const csv = [
        cabecalho,
        `E2E Import Um,e2e.import1@pidge.test,ALUNO,99998001,ZZU,PRIMEIRO,MANHA,${ANO}`,
        `E2E Import Dois,e2e.import2@pidge.test,ALUNO,99998002,ZZU,SEGUNDO,TARDE,${ANO}`,
        'E2E Import Gestor,e2e.import3@pidge.test,ADMIN,,,,,',
      ].join('\n');

      const { body } = await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .attach('arquivo', Buffer.from(csv), 'alunos.csv')
        .expect(201);

      expect(body).toEqual({
        criados: 3,
        matriculados: 0,
        ignorados: 0,
        erros: [],
      });

      const criado = await amb.prisma.usuario.findFirstOrThrow({
        where: { email: 'e2e.import1@pidge.test' },
        include: { perfisAluno: true },
      });
      expect(criado.precisaTrocarSenha).toBe(true);
      expect(criado.matricula).toBe('99998001');
    });

    it('é idempotente: reimportar conta como ignorado', async () => {
      const csv = [
        cabecalho,
        `E2E Import Rep,e2e.rep@pidge.test,ALUNO,99998010,ZZU,PRIMEIRO,MANHA,${ANO}`,
      ].join('\n');

      await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .attach('arquivo', Buffer.from(csv), 'alunos.csv')
        .expect(201);

      const { body } = await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .attach('arquivo', Buffer.from(csv), 'alunos.csv')
        .expect(201);

      expect(body).toEqual({
        criados: 0,
        matriculados: 0,
        ignorados: 1,
        erros: [],
      });
    });

    it('vira o ano letivo: mesma pessoa, matrícula nova', async () => {
      const em2026 = [
        cabecalho,
        `E2E Virada,e2e.virada@pidge.test,ALUNO,99998100,ZZU,PRIMEIRO,MANHA,2026`,
      ].join('\n');

      const primeira = await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .attach('arquivo', Buffer.from(em2026), 'alunos.csv')
        .expect(201);

      expect(primeira.body).toMatchObject({ criados: 1, matriculados: 0 });

      // 2027: um sobe de série, e é a mesma conta.
      const em2027 = [
        cabecalho,
        `E2E Virada,e2e.virada@pidge.test,ALUNO,99998100,ZZU,SEGUNDO,MANHA,2027`,
      ].join('\n');

      const segunda = await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .attach('arquivo', Buffer.from(em2027), 'alunos.csv')
        .expect(201);

      expect(segunda.body).toEqual({
        criados: 0,
        matriculados: 1,
        ignorados: 0,
        erros: [],
      });

      const usuario = await amb.prisma.usuario.findFirstOrThrow({
        where: { email: 'e2e.virada@pidge.test' },
        include: { perfisAluno: { orderBy: { anoLetivo: 'asc' } } },
      });

      expect(usuario.perfisAluno).toHaveLength(2);
      expect(usuario.perfisAluno.map((p) => [p.anoLetivo, p.serie])).toEqual([
        [2026, Serie.PRIMEIRO],
        [2027, Serie.SEGUNDO],
      ]);
      // A matrícula acompanha a pessoa, não o ano — por isso mora na conta.
      expect(usuario.matricula).toBe('99998100');
    });

    it('repetência: mesma série no ano seguinte', async () => {
      const base = (ano: number, serie: string): string =>
        [
          cabecalho,
          `E2E Repete,e2e.repete@pidge.test,ALUNO,99998110,ZZU,${serie},TARDE,${ano}`,
        ].join('\n');

      await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .attach('arquivo', Buffer.from(base(2026, 'PRIMEIRO')), 'a.csv')
        .expect(201);

      const { body } = await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .attach('arquivo', Buffer.from(base(2027, 'PRIMEIRO')), 'a.csv')
        .expect(201);

      expect(body).toMatchObject({ criados: 0, matriculados: 1 });

      const usuario = await amb.prisma.usuario.findFirstOrThrow({
        where: { email: 'e2e.repete@pidge.test' },
        include: { perfisAluno: { orderBy: { anoLetivo: 'asc' } } },
      });

      expect(usuario.perfisAluno.map((p) => [p.anoLetivo, p.serie])).toEqual([
        [2026, Serie.PRIMEIRO],
        [2027, Serie.PRIMEIRO],
      ]);
    });

    it('gestor que já existe é ignorado, sem trocar papel', async () => {
      const csv = [
        cabecalho,
        `E2E Outro Nome,${EMAIL_ADMIN},ALUNO,99998120,ZZU,PRIMEIRO,MANHA,${ANO}`,
      ].join('\n');

      const { body } = await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .attach('arquivo', Buffer.from(csv), 'alunos.csv')
        .expect(201);

      expect(body).toMatchObject({ criados: 0, matriculados: 0, ignorados: 1 });

      const admin = await amb.prisma.usuario.findFirstOrThrow({
        where: { email: EMAIL_ADMIN },
      });
      expect(admin.papel).toBe(Papel.ADMIN);
    });

    it('reporta erro por linha e importa o resto', async () => {
      const csv = [
        cabecalho,
        `E2E Bom,e2e.bom@pidge.test,ALUNO,99998020,ZZU,PRIMEIRO,MANHA,${ANO}`,
        `E2E Curso Errado,e2e.ruim1@pidge.test,ALUNO,99998021,NAOEXISTE,PRIMEIRO,MANHA,${ANO}`,
        `E2E Serie Errada,e2e.ruim2@pidge.test,ALUNO,99998022,ZZU,QUARTO,MANHA,${ANO}`,
        `E2E Gestor Sem Email,,ADMIN,,,,,`,
      ].join('\n');

      const { body } = await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .attach('arquivo', Buffer.from(csv), 'alunos.csv')
        .expect(201);

      expect(body.criados).toBe(1);
      expect(body.erros).toHaveLength(3);
      expect(body.erros.map((e: { linha: number }) => e.linha)).toEqual([
        3, 4, 5,
      ]);
      expect(body.erros[0].motivo).toContain('NAOEXISTE');
      expect(body.erros[1].motivo).toContain('Série inválida');
      expect(body.erros[2].motivo).toContain('email');
    });

    it('linha com matrícula fora do formato vira erro e não cria a conta', async () => {
      const csv = [
        cabecalho,
        `E2E RM Curto,e2e.rm.curto@pidge.test,ALUNO,9999805,ZZU,PRIMEIRO,MANHA,${ANO}`,
        `E2E RM Certo,e2e.rm.certo@pidge.test,ALUNO,99998051,ZZU,PRIMEIRO,MANHA,${ANO}`,
      ].join('\n');

      const { body } = await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .attach('arquivo', Buffer.from(csv), 'alunos.csv')
        .expect(201);

      expect(body.criados).toBe(1);
      expect(body.erros).toEqual([
        {
          linha: 2,
          motivo:
            'Matrícula inválida: "9999805". A matrícula (RM) tem 8 dígitos, só números. Ex.: 20240018.',
        },
      ]);
      expect(
        await amb.prisma.usuario.findUnique({ where: { matricula: '9999805' } }),
      ).toBeNull();
    });

    it('importa aluno sem e-mail: o login dele é a matrícula', async () => {
      const csv = [
        cabecalho,
        `E2E Sem Email,,ALUNO,99998023,ZZU,PRIMEIRO,MANHA,${ANO}`,
      ].join('\n');

      const { body } = await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .attach('arquivo', Buffer.from(csv), 'alunos.csv')
        .expect(201);

      expect(body).toMatchObject({ criados: 1, erros: [] });

      const criado = await amb.prisma.usuario.findUniqueOrThrow({
        where: { matricula: '99998023' },
      });
      expect(criado.email).toBeNull();
    });

    it('e-mail já usado por outra matrícula vira erro de linha', async () => {
      const csv = [
        cabecalho,
        `E2E Dup A,e2e.dup@pidge.test,ALUNO,99998030,ZZU,PRIMEIRO,MANHA,${ANO}`,
        `E2E Dup B,e2e.dup@pidge.test,ALUNO,99998031,ZZU,PRIMEIRO,MANHA,${ANO}`,
      ].join('\n');

      const { body } = await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .attach('arquivo', Buffer.from(csv), 'alunos.csv')
        .expect(201);

      expect(body.criados).toBe(1);
      expect(body.erros).toHaveLength(1);
      expect(body.erros[0]).toMatchObject({ linha: 3 });
      expect(body.erros[0].motivo).toContain('99998030');
    });

    it('a mesma matrícula duas vezes no arquivo é ignorada na segunda', async () => {
      const csv = [
        cabecalho,
        `E2E Mesma A,,ALUNO,99998035,ZZU,PRIMEIRO,MANHA,${ANO}`,
        `E2E Mesma B,,ALUNO,99998035,ZZU,PRIMEIRO,MANHA,${ANO}`,
      ].join('\n');

      const { body } = await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .attach('arquivo', Buffer.from(csv), 'alunos.csv')
        .expect(201);

      expect(body).toMatchObject({ criados: 1, ignorados: 1, erros: [] });
    });

    it('importa XLSX igual ao CSV', async () => {
      const planilha = new ExcelJS.Workbook();
      const aba = planilha.addWorksheet('alunos');
      aba.addRow(cabecalho.split(','));
      aba.addRow([
        'E2E Xlsx',
        'e2e.xlsx@pidge.test',
        'ALUNO',
        '99998040',
        'ZZU',
        'TERCEIRO',
        'MANHA',
        ANO,
      ]);
      const arquivo = Buffer.from(
        (await planilha.xlsx.writeBuffer()) as ArrayBuffer,
      );

      const { body } = await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .attach('arquivo', arquivo, 'alunos.xlsx')
        .expect(201);

      expect(body).toEqual({
        criados: 1,
        matriculados: 0,
        ignorados: 0,
        erros: [],
      });
    });
  });

  describe('fila de entrega de credenciais', () => {
    it('criar uma conta pela API não gera pendência: o SA já vê a senha', async () => {
      const criacao = await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({
          nome: 'E2E Fila Direta',
          email: 'e2e.fila.direta@pidge.test',
          papel: Papel.ADMIN,
        })
        .expect(201);

      expect(criacao.body.senhaProvisoria).toEqual(expect.any(String));
      expect(
        await amb.prisma.entregaPendente.count({
          where: { usuarioId: criacao.body.usuario.id as string },
        }),
      ).toBe(0);
    });

    it('a importação gera pendência, e resetar-senha a fecha', async () => {
      const csv = [
        'nome,email,papel,matricula,curso,serie,turno,anoLetivo',
        `E2E Fila Import,e2e.fila.import@pidge.test,ALUNO,99998200,ZZU,PRIMEIRO,MANHA,${ANO}`,
      ].join('\n');

      await request(amb.servidor)
        .post(`${BASE}/importar`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .attach('arquivo', Buffer.from(csv), 'alunos.csv')
        .expect(201);

      const usuario = await amb.prisma.usuario.findFirstOrThrow({
        where: { email: 'e2e.fila.import@pidge.test' },
      });

      const fila = await request(amb.servidor)
        .get(`${BASE}/entregas-pendentes`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(200);

      const pendencia = fila.body.dados.find(
        (p: { usuario: { id: string } }) => p.usuario.id === usuario.id,
      );
      expect(pendencia).toBeDefined();
      expect(pendencia.tipo).toBe('SENHA_PROVISORIA');
      // A fila diz de quem é a pendência, nunca qual é a senha.
      expect(Object.keys(pendencia)).toEqual([
        'id',
        'tipo',
        'criadoEm',
        'usuario',
      ]);

      const reset = await request(amb.servidor)
        .post(`${BASE}/${usuario.id}/resetar-senha`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(200);
      expect(reset.body.senhaProvisoria).toEqual(expect.any(String));

      const depois = await request(amb.servidor)
        .get(`${BASE}/entregas-pendentes`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(200);

      expect(
        depois.body.dados.filter(
          (p: { usuario: { id: string } }) => p.usuario.id === usuario.id,
        ),
      ).toEqual([]);
    });

    it('esqueci a senha entra na fila, sem duplicar em pedidos repetidos', async () => {
      const id = await criarUsuario(
        amb.prisma,
        'e2e.esqueci@pidge.test',
        Papel.ADMIN,
      );

      for (let i = 0; i < 3; i += 1) {
        await request(amb.servidor)
          .post('/api/v1/auth/senha/esqueci')
          .send({ identificador: 'e2e.esqueci@pidge.test' })
          .expect(202);
      }

      const abertas = await amb.prisma.entregaPendente.count({
        where: { usuarioId: id, entregueEm: null },
      });
      expect(abertas).toBe(1);
    });

    it('concluir marca como entregue sem gerar senha nova', async () => {
      const id = await criarUsuario(
        amb.prisma,
        'e2e.concluir@pidge.test',
        Papel.ADMIN,
      );
      const pendencia = await amb.prisma.entregaPendente.create({
        data: { usuarioId: id, tipo: 'SENHA_PROVISORIA' },
      });

      await request(amb.servidor)
        .post(`${BASE}/entregas-pendentes/${pendencia.id}/concluir`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(204);

      const registro = await amb.prisma.entregaPendente.findUniqueOrThrow({
        where: { id: pendencia.id },
      });
      expect(registro.entregueEm).not.toBeNull();
      expect(registro.entreguePorId).not.toBeNull();

      // Concluir de novo não encontra nada aberto.
      await request(amb.servidor)
        .post(`${BASE}/entregas-pendentes/${pendencia.id}/concluir`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(404);
    });
  });
});
