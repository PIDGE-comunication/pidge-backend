import { NivelObrig, Papel, Serie, StatusComunicado, Turno } from '@prisma/client';
import request from 'supertest';

import {
  Ambiente,
  autenticar,
  criarUsuario,
  limparDadosDeTeste,
  subirAplicacao,
} from './ambiente';

const COMUNICADOS = '/api/v1/comunicados';
const DASHBOARD = '/api/v1/dashboard';
const ANO = 2026;
const HORA = 3_600_000;

const EMAIL_SA = 'e2e.dsh.sa@pidge.test';
const EMAIL_ADMIN = 'e2e.dsh.admin@pidge.test';
const EMAIL_ADMIN2 = 'e2e.dsh.admin2@pidge.test';
const EMAIL_GREMIO = 'e2e.dsh.gremio@pidge.test';
const EMAIL_ALUNO = 'e2e.dsh.aluno@pidge.test';
const EMAIL_ALUNO_FORA = 'e2e.dsh.aluno.fora@pidge.test';

const BASE = Date.now();
const daquiA = (horas: number): string => new Date(BASE + horas * HORA).toISOString();
const evento = (inicio: number, fim: number) => ({
  inicioEvento: daquiA(inicio),
  fimEvento: daquiA(fim),
});

type Painel = Record<string, unknown>;

describe('Dashboard (e2e)', () => {
  let amb: Ambiente;
  let tokenSa: string;
  let tokenAdmin: string;
  let tokenAdmin2: string;
  let tokenGremio: string;
  let tokenAluno: string;
  let tokenAlunoFora: string;
  let cursoId: string;

  beforeAll(async () => {
    amb = await subirAplicacao();
    await limparDadosDeTeste(amb.prisma);

    const curso = await amb.prisma.curso.create({
      data: { nome: 'E2E Curso Dashboard', sigla: 'ZZH' },
    });
    cursoId = curso.id;

    await criarUsuario(amb.prisma, EMAIL_SA, Papel.SUPER_ADMIN);
    await criarUsuario(amb.prisma, EMAIL_ADMIN, Papel.ADMIN);
    await criarUsuario(amb.prisma, EMAIL_ADMIN2, Papel.ADMIN);
    await criarUsuario(amb.prisma, EMAIL_GREMIO, Papel.GREMIO);
    await matricular(EMAIL_ALUNO, 'ZZH9001', Serie.TERCEIRO, Turno.TARDE);
    await matricular(EMAIL_ALUNO_FORA, 'ZZH9002', Serie.PRIMEIRO, Turno.MANHA);

    tokenSa = await autenticar(amb.servidor, EMAIL_SA);
    tokenAdmin = await autenticar(amb.servidor, EMAIL_ADMIN);
    tokenAdmin2 = await autenticar(amb.servidor, EMAIL_ADMIN2);
    tokenGremio = await autenticar(amb.servidor, EMAIL_GREMIO);
    tokenAluno = await autenticar(amb.servidor, EMAIL_ALUNO);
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
    await amb.prisma.notificacao.deleteMany({
      where: { usuario: { email: { contains: '@pidge.test' } } },
    });
  });

  async function matricular(
    email: string,
    matricula: string,
    serie: Serie,
    turno: Turno,
  ): Promise<void> {
    const id = await criarUsuario(amb.prisma, email, Papel.ALUNO, matricula);
    await amb.prisma.perfilAluno.create({
      data: { usuarioId: id, anoLetivo: ANO, cursoId, serie, turno },
    });
  }

  const como = (
    token: string,
    metodo: 'get' | 'post' | 'patch' | 'delete',
    caminho: string,
  ) => request(amb.servidor)[metodo](caminho).set('Authorization', `Bearer ${token}`);

  async function painelDe(token: string): Promise<Painel> {
    const { body } = await como(token, 'get', DASHBOARD).expect(200);
    return body as Painel;
  }

  async function criar(
    token: string,
    extra: Record<string, unknown> = {},
  ): Promise<string> {
    const { body } = await como(token, 'post', COMUNICADOS)
      .send({
        titulo: 'E2E Comunicado',
        corpo: '## Conteúdo',
        nivel: NivelObrig.OPCIONAL,
        inicioExibicao: daquiA(-24),
        fimExibicao: daquiA(72),
        ...evento(2, 4),
        segmentos: [{ cursoId, serie: Serie.TERCEIRO, turno: Turno.TARDE }],
        ...extra,
      })
      .expect(201);

    return (body as { id: string }).id;
  }

  const publicar = (token: string, id: string, confirmarConflitos: string[] = []) =>
    como(token, 'post', `${COMUNICADOS}/${id}/publicar`).send({ confirmarConflitos });

  async function publicado(
    token: string,
    extra: Record<string, unknown> = {},
  ): Promise<string> {
    const id = await criar(token, extra);
    await publicar(token, id).expect(200);
    return id;
  }

  const idsDe = (lista: unknown): string[] =>
    (lista as { id: string }[]).map((item) => item.id);

  it('exige login', async () => {
    await request(amb.servidor).get(DASHBOARD).expect(401);
  });

  describe('aluno — a tela de início (§8)', () => {
    it('tem exatamente os campos do aluno', async () => {
      const painel = await painelDe(tokenAluno);

      expect(painel.papel).toBe(Papel.ALUNO);
      expect(Object.keys(painel).sort()).toEqual([
        'comunicadosNaoLidos',
        'naoLidos',
        'notificacoesNaoLidas',
        'papel',
        'proximos',
      ]);
    });

    it('não lidos são os do mural que ele ainda não abriu, inclusive os informativos', async () => {
      const antes = await painelDe(tokenAluno);

      const informativo = await publicado(tokenAdmin, {
        titulo: 'E2E Informativo',
        nivel: NivelObrig.INFORMATIVO,
        inicioEvento: null,
        fimEvento: null,
      });
      const opcional = await publicado(tokenAdmin, {
        titulo: 'E2E Opcional',
        ...evento(6, 7),
      });

      const comDois = await painelDe(tokenAluno);
      expect(comDois.comunicadosNaoLidos).toBe(
        (antes.comunicadosNaoLidos as number) + 2,
      );
      // O mais recente primeiro.
      expect(idsDe(comDois.naoLidos).slice(0, 2)).toEqual([opcional, informativo]);
      expect((comDois.naoLidos as { titulo: string }[])[0]).toMatchObject({
        titulo: 'E2E Opcional',
        nivel: NivelObrig.OPCIONAL,
      });

      await como(tokenAluno, 'post', `${COMUNICADOS}/${informativo}/leitura`).expect(200);

      const comUm = await painelDe(tokenAluno);
      expect(comUm.comunicadosNaoLidos).toBe((antes.comunicadosNaoLidos as number) + 1);
      expect(idsDe(comUm.naoLidos)).not.toContain(informativo);
      expect(idsDe(comUm.naoLidos)).toContain(opcional);
    });

    it('obrigatório não lido conta, mesmo já estando na agenda', async () => {
      const antes = await painelDe(tokenAluno);

      const id = await publicado(tokenAdmin, {
        titulo: 'E2E Obrigatório',
        nivel: NivelObrig.OBRIGATORIO,
      });

      const depois = await painelDe(tokenAluno);
      expect(depois.comunicadosNaoLidos).toBe((antes.comunicadosNaoLidos as number) + 1);
      expect(idsDe(depois.naoLidos)).toContain(id);
      expect(depois.notificacoesNaoLidas).toBe(1);
      expect(
        (depois.proximos as { comunicado: { id: string } }[]).map((p) => p.comunicado.id),
      ).toContain(id);
    });

    it('rascunho e comunicado de outra turma não aparecem', async () => {
      const antes = await painelDe(tokenAlunoFora);

      await criar(tokenAdmin, { titulo: 'E2E Rascunho' });
      await publicado(tokenAdmin, { titulo: 'E2E Do 3º tarde' });

      const depois = await painelDe(tokenAlunoFora);
      expect(depois.comunicadosNaoLidos).toBe(antes.comunicadosNaoLidos);
      expect(depois.proximos).toEqual([]);
    });

    it('a lista de não lidos é curta: no máximo 5, com o total à parte', async () => {
      for (let i = 0; i < 6; i += 1) {
        await publicado(tokenAdmin, {
          titulo: `E2E Informativo ${String(i)}`,
          nivel: NivelObrig.INFORMATIVO,
          inicioEvento: null,
          fimEvento: null,
        });
      }

      const painel = await painelDe(tokenAluno);

      expect(painel.naoLidos).toHaveLength(5);
      expect(painel.comunicadosNaoLidos as number).toBeGreaterThanOrEqual(6);
    });
  });

  describe('Admin e Grêmio — o painel da gestão (§8)', () => {
    it('conta os comunicados do usuário por status, com os seis sempre presentes', async () => {
      const vazio = await painelDe(tokenAdmin);

      expect(vazio.papel).toBe(Papel.ADMIN);
      expect(Object.keys(vazio).sort()).toEqual([
        'conflitosPendentes',
        'meusComunicados',
        'notificacoesNaoLidas',
        'papel',
        'proximosEventos',
        'ultimosComunicados',
      ]);
      expect(vazio.meusComunicados).toEqual({
        RASCUNHO: 0,
        AGUARDANDO_AUTORIZACAO: 0,
        AUTORIZADO: 0,
        REJEITADO: 0,
        PUBLICADO: 0,
        ARQUIVADO: 0,
      });

      await criar(tokenAdmin, { titulo: 'E2E Rascunho 1' });
      await criar(tokenAdmin, { titulo: 'E2E Rascunho 2' });
      await publicado(tokenAdmin, { titulo: 'E2E Publicado' });
      const arquivado = await publicado(tokenAdmin, {
        titulo: 'E2E Arquivado',
        ...evento(6, 7),
      });
      await como(tokenAdmin, 'post', `${COMUNICADOS}/${arquivado}/arquivar`).expect(200);
      // De outro autor: não entra na conta.
      await criar(tokenAdmin2, { titulo: 'E2E Do outro' });

      const painel = await painelDe(tokenAdmin);
      expect(painel.meusComunicados).toMatchObject({
        RASCUNHO: 2,
        PUBLICADO: 1,
        ARQUIVADO: 1,
        AUTORIZADO: 0,
      });
    });

    it('últimos comunicados: os 5 mais recentes do usuário, com excluído de fora', async () => {
      const ids: string[] = [];
      for (let i = 0; i < 6; i += 1) {
        ids.push(await criar(tokenAdmin, { titulo: `E2E Rascunho ${String(i)}` }));
      }
      await como(tokenAdmin, 'delete', `${COMUNICADOS}/${ids[5]}`).expect(204);

      const painel = await painelDe(tokenAdmin);

      expect(idsDe(painel.ultimosComunicados)).toEqual(ids.slice(0, 5).reverse());
      expect((painel.ultimosComunicados as Painel[])[0]).toEqual({
        id: ids[4],
        titulo: 'E2E Rascunho 4',
        nivel: NivelObrig.OPCIONAL,
        status: StatusComunicado.RASCUNHO,
        inicioEvento: daquiA(2),
        fimEvento: daquiA(4),
        local: null,
        criadoEm: expect.any(String) as unknown,
      });
    });

    it('próximos eventos: só os publicados do usuário que ainda não terminaram', async () => {
      const depois = await publicado(tokenAdmin, { titulo: 'E2E Depois', ...evento(10, 11) });
      const antes = await publicado(tokenAdmin, { titulo: 'E2E Antes', ...evento(2, 3) });
      await publicado(tokenAdmin, { titulo: 'E2E Passou', ...evento(-5, -4) });
      await criar(tokenAdmin, { titulo: 'E2E Rascunho', ...evento(6, 7) });
      await publicado(tokenAdmin, {
        titulo: 'E2E Sem evento',
        nivel: NivelObrig.INFORMATIVO,
        inicioEvento: null,
        fimEvento: null,
      });
      await publicado(tokenAdmin2, { titulo: 'E2E Do outro', ...evento(14, 15) });

      const painel = await painelDe(tokenAdmin);

      expect(idsDe(painel.proximosEventos)).toEqual([antes, depois]);
    });

    it('conta os conflitos pendentes que envolvem o usuário e as notificações', async () => {
      const a = await publicado(tokenAdmin, { titulo: 'E2E A' });
      const b = await criar(tokenAdmin2, { titulo: 'E2E B' });
      await publicar(tokenAdmin2, b, [a]).expect(200);

      const doAutorDeA = await painelDe(tokenAdmin);
      expect(doAutorDeA.conflitosPendentes).toBe(1);
      // Foi avisado do conflito.
      expect(doAutorDeA.notificacoesNaoLidas).toBe(1);

      const doAutorDeB = await painelDe(tokenAdmin2);
      expect(doAutorDeB.conflitosPendentes).toBe(1);
      expect(doAutorDeB.notificacoesNaoLidas).toBe(0);
    });

    it('o grêmio recebe o mesmo formato, com o papel dele e a fila própria', async () => {
      const id = await criar(tokenGremio, { titulo: 'E2E Festa' });
      await como(tokenGremio, 'post', `${COMUNICADOS}/${id}/autorizacao`).expect(201);

      const painel = await painelDe(tokenGremio);

      expect(painel.papel).toBe(Papel.GREMIO);
      expect(painel.meusComunicados).toMatchObject({
        RASCUNHO: 0,
        AGUARDANDO_AUTORIZACAO: 1,
      });
      expect(painel).not.toHaveProperty('autorizacoesPendentes');
    });
  });

  describe('Super Admin — o painel de administração (§8)', () => {
    it('tem exatamente os campos do Super Admin', async () => {
      const painel = await painelDe(tokenSa);

      expect(painel.papel).toBe(Papel.SUPER_ADMIN);
      expect(Object.keys(painel).sort()).toEqual([
        'autorizacoesPendentes',
        'conflitosPendentes',
        'conflitosRecentes',
        'entregasPendentes',
        'filaDeAutorizacoes',
        // Desde 24/11/2026 o SA também vê os comunicados dele.
        'meusComunicados',
        'notificacoesNaoLidas',
        'papel',
        'proximosEventos',
        'ultimosComunicados',
        'usuarios',
      ]);
      expect(Object.keys(painel.usuarios as object).sort()).toEqual([
        'ADMIN',
        'ALUNO',
        'GREMIO',
        'SUPER_ADMIN',
      ]);
      expect(painel.entregasPendentes).toEqual(expect.any(Number));
    });

    it('conta as contas ativas por papel', async () => {
      const antes = (await painelDe(tokenSa)).usuarios as Record<Papel, number>;

      const novo = await criarUsuario(amb.prisma, 'e2e.dsh.novo@pidge.test', Papel.GREMIO);
      const inativo = await criarUsuario(amb.prisma, 'e2e.dsh.inativo@pidge.test', Papel.GREMIO);
      await amb.prisma.usuario.update({ where: { id: inativo }, data: { ativo: false } });

      const depois = (await painelDe(tokenSa)).usuarios as Record<Papel, number>;

      expect(depois.GREMIO).toBe(antes.GREMIO + 1);
      expect(depois.ADMIN).toBe(antes.ADMIN);
      // Os do próprio teste: 2 admins, 1 SA e 2 alunos, no mínimo.
      expect(depois.ADMIN).toBeGreaterThanOrEqual(2);
      expect(depois.SUPER_ADMIN).toBeGreaterThanOrEqual(1);
      expect(depois.ALUNO).toBeGreaterThanOrEqual(2);

      await amb.prisma.usuario.deleteMany({ where: { id: { in: [novo, inativo] } } });
    });

    it('mostra a fila de autorizações e avisa pelo contador e pela notificação', async () => {
      const antes = await painelDe(tokenSa);

      const id = await criar(tokenGremio, { titulo: 'E2E Festa' });
      const { body } = await como(
        tokenGremio,
        'post',
        `${COMUNICADOS}/${id}/autorizacao`,
      ).expect(201);
      const solicitacaoId = (body as { id: string }).id;

      const depois = await painelDe(tokenSa);

      expect(depois.autorizacoesPendentes).toBe((antes.autorizacoesPendentes as number) + 1);
      expect(depois.notificacoesNaoLidas).toBe((antes.notificacoesNaoLidas as number) + 1);
      expect((depois.filaDeAutorizacoes as unknown[]).length).toBeLessThanOrEqual(5);

      // Com a fila do banco de desenvolvimento vazia, a solicitação aparece nela.
      if ((antes.autorizacoesPendentes as number) < 5) {
        expect(depois.filaDeAutorizacoes).toContainEqual(
          expect.objectContaining({
            id: solicitacaoId,
            status: 'PENDENTE',
            comunicado: expect.objectContaining({ id, titulo: 'E2E Festa' }) as unknown,
          }),
        );
      }
    });

    it('vê os conflitos pendentes da escola inteira, não só os seus', async () => {
      const antes = await painelDe(tokenSa);

      const a = await publicado(tokenAdmin, { titulo: 'E2E A' });
      const b = await criar(tokenAdmin2, { titulo: 'E2E B' });
      await publicar(tokenAdmin2, b, [a]).expect(200);
      const conflito = await amb.prisma.conflito.findFirstOrThrow({
        where: { comunicadoAId: a, comunicadoBId: b },
      });

      const depois = await painelDe(tokenSa);

      expect(depois.conflitosPendentes).toBe((antes.conflitosPendentes as number) + 1);
      // O mais recente vem primeiro.
      expect(idsDe(depois.conflitosRecentes)[0]).toBe(conflito.id);
    });
  });
});
