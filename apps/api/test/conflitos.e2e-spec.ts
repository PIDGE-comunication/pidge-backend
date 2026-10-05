import {
  NivelObrig,
  Papel,
  Serie,
  StatusComunicado,
  StatusConflito,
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

const COMUNICADOS = '/api/v1/comunicados';
const CONFLITOS = '/api/v1/conflitos';
const VERIFICAR = `${COMUNICADOS}/verificar-conflitos`;
const ANO = 2026;
const HORA = 3_600_000;

const EMAIL_SA = 'e2e.cfl.sa@pidge.test';
const EMAIL_ADMIN = 'e2e.cfl.admin@pidge.test';
const EMAIL_ADMIN2 = 'e2e.cfl.admin2@pidge.test';
const EMAIL_GREMIO = 'e2e.cfl.gremio@pidge.test';
const EMAIL_ALUNO = 'e2e.cfl.aluno@pidge.test';

const ID_INEXISTENTE = '00000000-0000-4000-8000-000000000000';
const NOME_DO_CURSO = 'E2E Curso Conflitos';

/** Base fixa do arquivo, para os horários dos testes serem exatos entre si. */
const BASE = Date.now();
const daquiA = (horas: number): string => new Date(BASE + horas * HORA).toISOString();

const EM_EXIBICAO = { inicioExibicao: daquiA(-24), fimExibicao: daquiA(72) };

/** Evento das `inicio` às `fim` horas a partir da base. */
const evento = (inicio: number, fim: number) => ({
  inicioEvento: daquiA(inicio),
  fimEvento: daquiA(fim),
});

interface Choque {
  comunicadoId: string;
  titulo: string;
  autor: { id: string; nome: string };
  minutosSobrepostos: number;
  alunosAfetados: number;
  segmentosEmComum: {
    cursoId: string | null;
    curso: string;
    serie: Serie | null;
    turno: Turno | null;
  }[];
}

interface ConflitoDaApi {
  id: string;
  status: StatusConflito;
  alunosAfetados: number;
  minutosSobrepostos: number;
  observacao: string | null;
  resolvidoEm: string | null;
  resolvidoPor: { id: string; nome: string } | null;
  comunicadoA: { id: string; titulo: string; autor: { id: string } };
  comunicadoB: { id: string; titulo: string; autor: { id: string } };
}

describe('Conflitos (e2e)', () => {
  let amb: Ambiente;
  let tokenSa: string;
  let tokenAdmin: string;
  let tokenAdmin2: string;
  let tokenGremio: string;
  let tokenAluno: string;
  let cursoId: string;
  let saId: string;
  let adminId: string;
  let admin2Id: string;

  beforeAll(async () => {
    amb = await subirAplicacao();
    await limparDadosDeTeste(amb.prisma);

    const curso = await amb.prisma.curso.create({
      data: { nome: NOME_DO_CURSO, sigla: 'ZZC' },
    });
    cursoId = curso.id;

    saId = await criarUsuario(amb.prisma, EMAIL_SA, Papel.SUPER_ADMIN);
    adminId = await criarUsuario(amb.prisma, EMAIL_ADMIN, Papel.ADMIN);
    admin2Id = await criarUsuario(amb.prisma, EMAIL_ADMIN2, Papel.ADMIN);
    await criarUsuario(amb.prisma, EMAIL_GREMIO, Papel.GREMIO);

    // Dois alunos no 3º tarde e um no 1º manhã, todos do curso de teste.
    await matricular(EMAIL_ALUNO, 'ZZC9001', Serie.TERCEIRO, Turno.TARDE);
    await matricular('e2e.cfl.aluno2@pidge.test', 'ZZC9002', Serie.TERCEIRO, Turno.TARDE);
    await matricular('e2e.cfl.aluno3@pidge.test', 'ZZC9003', Serie.PRIMEIRO, Turno.MANHA);

    tokenSa = await autenticar(amb.servidor, EMAIL_SA);
    tokenAdmin = await autenticar(amb.servidor, EMAIL_ADMIN);
    tokenAdmin2 = await autenticar(amb.servidor, EMAIL_ADMIN2);
    tokenGremio = await autenticar(amb.servidor, EMAIL_GREMIO);
    tokenAluno = await autenticar(amb.servidor, EMAIL_ALUNO);
  });

  afterAll(async () => {
    await limparDadosDeTeste(amb.prisma);
    await amb.app.close();
  });

  afterEach(async () => {
    // O conflito sai junto, pela cascata.
    await amb.prisma.comunicado.deleteMany({
      where: { titulo: { startsWith: 'E2E ' } },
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

  const TERCEIRO_TARDE = () => ({ cursoId, serie: Serie.TERCEIRO, turno: Turno.TARDE });

  /** Corpo de criação: 3º tarde do curso de teste, das 2h às 4h. */
  function corpo(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      titulo: 'E2E Conflito',
      corpo: '## Conteúdo',
      nivel: NivelObrig.OPCIONAL,
      ...EM_EXIBICAO,
      ...evento(2, 4),
      segmentos: [TERCEIRO_TARDE()],
      ...extra,
    };
  }

  async function criar(
    extra: Record<string, unknown> = {},
    token = tokenAdmin,
  ): Promise<string> {
    const { body } = await request(amb.servidor)
      .post(COMUNICADOS)
      .set('Authorization', `Bearer ${token}`)
      .send(corpo(extra))
      .expect(201);

    return (body as { id: string }).id;
  }

  const publicar = (id: string, confirmarConflitos?: string[], token = tokenAdmin) =>
    request(amb.servidor)
      .post(`${COMUNICADOS}/${id}/publicar`)
      .set('Authorization', `Bearer ${token}`)
      .send(confirmarConflitos === undefined ? {} : { confirmarConflitos });

  const editar = (id: string, mudanca: Record<string, unknown>, token = tokenAdmin) =>
    request(amb.servidor)
      .patch(`${COMUNICADOS}/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send(mudanca);

  const como = (token: string, metodo: 'get' | 'post', caminho: string) =>
    request(amb.servidor)[metodo](caminho).set('Authorization', `Bearer ${token}`);

  /** Cria e publica, sem esperar conflito. */
  async function publicado(
    extra: Record<string, unknown> = {},
    token = tokenAdmin,
  ): Promise<string> {
    const id = await criar(extra, token);
    await publicar(id, undefined, token).expect(200);
    return id;
  }

  /**
   * O cenário de quase todos os testes: A publicado pelo admin 1, B publicado
   * por cima pelo admin 2, com o conflito confirmado. Devolve o conflito.
   */
  async function parEmConflito(
    extraDeB: Record<string, unknown> = {},
  ): Promise<{ a: string; b: string; conflitoId: string }> {
    const a = await publicado({ titulo: 'E2E A' });
    const b = await criar({ titulo: 'E2E B', ...extraDeB }, tokenAdmin2);
    await publicar(b, [a], tokenAdmin2).expect(200);

    const conflito = await amb.prisma.conflito.findFirstOrThrow({
      where: { comunicadoAId: a, comunicadoBId: b },
    });

    return { a, b, conflitoId: conflito.id };
  }

  const conflitoNoBanco = (id: string) =>
    amb.prisma.conflito.findUniqueOrThrow({ where: { id } });

  const choquesDe = (body: unknown): Choque[] =>
    (body as { detalhes: { conflitos: Choque[] } }).detalhes.conflitos;

  describe('POST /comunicados/:id/publicar — §6.2', () => {
    it('4b: conflito sem confirmação é 409 com os detalhes, e nada é publicado', async () => {
      const a = await publicado({ titulo: 'E2E Reunião de pais' });
      const b = await criar({ titulo: 'E2E Palestra' }, tokenAdmin2);

      const { body } = await publicar(b, undefined, tokenAdmin2).expect(409);

      expect(body).toMatchObject({
        codigo: 'CONFLITO_DE_AGENDA',
        mensagem: '1 comunicado já ocupa esse horário para parte do público.',
      });
      expect(choquesDe(body)).toEqual([
        expect.objectContaining({
          comunicadoId: a,
          titulo: 'E2E Reunião de pais',
          autor: { id: adminId, nome: 'Usuário ADMIN' },
          inicioEvento: daquiA(2),
          fimEvento: daquiA(4),
          minutosSobrepostos: 120,
          alunosAfetados: 2,
          segmentosEmComum: [
            {
              cursoId,
              curso: NOME_DO_CURSO,
              serie: Serie.TERCEIRO,
              turno: Turno.TARDE,
            },
          ],
        }),
      ]);

      const naoPublicado = await amb.prisma.comunicado.findUniqueOrThrow({
        where: { id: b },
      });
      expect(naoPublicado.status).toBe(StatusComunicado.RASCUNHO);
      expect(await amb.prisma.conflito.count({ where: { comunicadoBId: b } })).toBe(0);
    });

    it('4c: com confirmarConflitos cobrindo tudo, publica e registra o conflito', async () => {
      const a = await publicado({ titulo: 'E2E A' });
      const b = await criar({ titulo: 'E2E B' }, tokenAdmin2);

      const { body } = await publicar(b, [a], tokenAdmin2).expect(200);

      expect((body as { status: string }).status).toBe(StatusComunicado.PUBLICADO);

      const conflitos = await amb.prisma.conflito.findMany({
        where: { OR: [{ comunicadoAId: b }, { comunicadoBId: b }] },
      });
      expect(conflitos).toHaveLength(1);
      // A é o que já estava publicado; B, o que veio por cima.
      expect(conflitos[0]).toMatchObject({
        comunicadoAId: a,
        comunicadoBId: b,
        status: StatusConflito.PENDENTE,
        alunosAfetados: 2,
        resolvidoEm: null,
      });
    });

    it('confirmação parcial devolve no 409 só o que faltou', async () => {
      const a1 = await publicado({ titulo: 'E2E A1', ...evento(2, 3) });
      const a2 = await publicado({ titulo: 'E2E A2', ...evento(3, 4) });
      const b = await criar({ titulo: 'E2E B', ...evento(2, 4) }, tokenAdmin2);

      const { body } = await publicar(b, [a1], tokenAdmin2).expect(409);

      expect(body).toMatchObject({ codigo: 'CONFLITO_DE_AGENDA' });
      expect(choquesDe(body).map((choque) => choque.comunicadoId)).toEqual([a2]);

      await publicar(b, [a1, a2], tokenAdmin2).expect(200);
      expect(await amb.prisma.conflito.count({ where: { comunicadoBId: b } })).toBe(2);
    });

    it('mede a sobreposição parcial em minutos', async () => {
      await publicado({ titulo: 'E2E A', ...evento(2, 4) });
      const b = await criar({ titulo: 'E2E B', ...evento(3.5, 6) });

      const { body } = await publicar(b).expect(409);

      expect(choquesDe(body)[0].minutosSobrepostos).toBe(30);
    });

    it.each([
      ['termina quando o outro começa', evento(4, 5)],
      ['é em outro horário', evento(10, 12)],
      ['não tem evento', { nivel: NivelObrig.INFORMATIVO, inicioEvento: null, fimEvento: null }],
    ])('4a: não há conflito com quem %s', async (_caso, extra) => {
      await publicado({ titulo: 'E2E A' });
      const b = await criar({ titulo: 'E2E B', ...extra });

      await publicar(b).expect(200);

      expect(await amb.prisma.conflito.count({ where: { comunicadoBId: b } })).toBe(0);
    });

    it('4a: mesmo horário para público diferente não é conflito', async () => {
      await publicado({ titulo: 'E2E A' });
      const b = await criar({
        titulo: 'E2E B',
        segmentos: [{ cursoId, serie: Serie.PRIMEIRO, turno: Turno.MANHA }],
      });

      await publicar(b).expect(200);
    });

    it('só PUBLICADO ocupa horário: rascunho e arquivado não conflitam', async () => {
      await criar({ titulo: 'E2E Rascunho' });
      const arquivado = await publicado({ titulo: 'E2E Arquivado' });
      await como(tokenAdmin, 'post', `${COMUNICADOS}/${arquivado}/arquivar`).expect(200);

      const b = await criar({ titulo: 'E2E B' });

      await publicar(b).expect(200);
    });

    it('o recorte em comum é a interseção dos dois públicos', async () => {
      // Curso inteiro x 3º ano tarde de qualquer curso → 3º tarde do curso.
      await publicado({
        titulo: 'E2E A',
        segmentos: [{ cursoId, serie: null, turno: null }],
      });
      const b = await criar({
        titulo: 'E2E B',
        segmentos: [{ cursoId: null, serie: Serie.TERCEIRO, turno: Turno.TARDE }],
      });

      const { body } = await publicar(b).expect(409);
      const [choque] = choquesDe(body).filter((c) => c.titulo === 'E2E A');

      expect(choque.alunosAfetados).toBe(2);
      expect(choque.segmentosEmComum).toEqual([
        { cursoId, curso: NOME_DO_CURSO, serie: Serie.TERCEIRO, turno: Turno.TARDE },
      ]);
    });

    it('recorte sem curso aparece como "Todos"', async () => {
      await publicado({
        titulo: 'E2E A',
        segmentos: [{ cursoId: null, serie: Serie.TERCEIRO, turno: Turno.TARDE }],
      });
      const b = await criar({
        titulo: 'E2E B',
        segmentos: [{ cursoId: null, serie: null, turno: Turno.TARDE }],
      });

      const { body } = await publicar(b).expect(409);
      const [choque] = choquesDe(body).filter((c) => c.titulo === 'E2E A');

      expect(choque.segmentosEmComum).toEqual([
        { cursoId: null, curso: 'Todos', serie: Serie.TERCEIRO, turno: Turno.TARDE },
      ]);
      // Todo o 3º tarde da escola: os 2 do teste e os do seed.
      expect(choque.alunosAfetados).toBeGreaterThanOrEqual(2);
    });
  });

  describe('POST /comunicados/verificar-conflitos — dry-run', () => {
    it('devolve o que a publicação encontraria, sem gravar nada', async () => {
      const a = await publicado({ titulo: 'E2E A' });

      const { body } = await como(tokenAdmin2, 'post', VERIFICAR)
        .send(corpo({ titulo: 'E2E ainda não existe' }))
        .expect(200);

      const { conflitos } = body as { conflitos: Choque[] };
      expect(conflitos).toHaveLength(1);
      expect(conflitos[0]).toMatchObject({
        comunicadoId: a,
        minutosSobrepostos: 120,
        alunosAfetados: 2,
      });
      expect(await amb.prisma.conflito.count({ where: { comunicadoAId: a } })).toBe(0);
      expect(
        await amb.prisma.comunicado.count({ where: { titulo: 'E2E ainda não existe' } }),
      ).toBe(0);
    });

    it('aceita o formulário pela metade: só segmentos e datas do evento', async () => {
      await publicado({ titulo: 'E2E A' });

      const { body } = await como(tokenAdmin, 'post', VERIFICAR)
        .send({ ...evento(2, 4), segmentos: [TERCEIRO_TARDE()] })
        .expect(200);

      expect((body as { conflitos: Choque[] }).conflitos).toHaveLength(1);
    });

    it('sem evento, ou sem conflito, devolve lista vazia', async () => {
      await publicado({ titulo: 'E2E A' });

      const semEvento = await como(tokenAdmin, 'post', VERIFICAR)
        .send({ segmentos: [TERCEIRO_TARDE()] })
        .expect(200);
      const outroHorario = await como(tokenAdmin, 'post', VERIFICAR)
        .send({ ...evento(10, 12), segmentos: [TERCEIRO_TARDE()] })
        .expect(200);

      expect(semEvento.body).toEqual({ conflitos: [] });
      expect(outroHorario.body).toEqual({ conflitos: [] });
    });

    it('com comunicadoId, o comunicado não conflita consigo mesmo', async () => {
      const a = await publicado({ titulo: 'E2E A' });

      const { body } = await como(tokenAdmin, 'post', VERIFICAR)
        .send({ ...corpo(), comunicadoId: a })
        .expect(200);

      expect(body).toEqual({ conflitos: [] });
    });

    it('com comunicadoId, não repete o conflito que já está em aberto', async () => {
      const { b } = await parEmConflito();

      const { body } = await como(tokenAdmin2, 'post', VERIFICAR)
        .send({ ...corpo(), comunicadoId: b })
        .expect(200);

      expect(body).toEqual({ conflitos: [] });
    });

    it('comunicadoId inexistente é COMUNICADO_NAO_ENCONTRADO', async () => {
      const { body } = await como(tokenAdmin, 'post', VERIFICAR)
        .send({ ...corpo(), comunicadoId: ID_INEXISTENTE })
        .expect(404);

      expect(body).toMatchObject({ codigo: 'COMUNICADO_NAO_ENCONTRADO' });
    });

    it('exige segmentos e recusa campo desconhecido', async () => {
      await como(tokenAdmin, 'post', VERIFICAR).send(evento(2, 4)).expect(400);
      await como(tokenAdmin, 'post', VERIFICAR)
        .send({ ...corpo(), inventado: true })
        .expect(400);
    });

    it('aluno não verifica', async () => {
      const { body } = await como(tokenAluno, 'post', VERIFICAR).send(corpo()).expect(403);

      expect(body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
    });
  });

  describe('GET /comunicados/:id/conflitos', () => {
    it('lista os conflitos do comunicado, de qualquer um dos dois lados', async () => {
      const { a, b, conflitoId } = await parEmConflito();

      const deA = await como(tokenGremio, 'get', `${COMUNICADOS}/${a}/conflitos`).expect(200);
      const deB = await como(tokenGremio, 'get', `${COMUNICADOS}/${b}/conflitos`).expect(200);

      for (const { body } of [deA, deB]) {
        expect(body).toHaveLength(1);
        expect((body as ConflitoDaApi[])[0]).toMatchObject({
          id: conflitoId,
          status: StatusConflito.PENDENTE,
          comunicadoA: { id: a, titulo: 'E2E A' },
          comunicadoB: { id: b, titulo: 'E2E B' },
        });
      }
    });

    it('comunicado sem conflito devolve lista vazia; inexistente, 404', async () => {
      const a = await publicado({ titulo: 'E2E A' });

      const { body } = await como(tokenAdmin, 'get', `${COMUNICADOS}/${a}/conflitos`).expect(200);
      expect(body).toEqual([]);

      await como(tokenAdmin, 'get', `${COMUNICADOS}/${ID_INEXISTENTE}/conflitos`).expect(404);
    });

    it('aluno não vê', async () => {
      const a = await publicado({ titulo: 'E2E A' });

      await como(tokenAluno, 'get', `${COMUNICADOS}/${a}/conflitos`).expect(403);
    });
  });

  describe('GET /conflitos e /conflitos/contagem', () => {
    const idsDe = (body: unknown): string[] =>
      (body as { dados: ConflitoDaApi[] }).dados.map((conflito) => conflito.id);

    it('os dois autores veem o conflito; quem não está envolvido, não', async () => {
      const { conflitoId } = await parEmConflito();

      const doAutorDeA = await como(tokenAdmin, 'get', `${CONFLITOS}?limite=100`).expect(200);
      const doAutorDeB = await como(tokenAdmin2, 'get', `${CONFLITOS}?limite=100`).expect(200);
      const doGremio = await como(tokenGremio, 'get', `${CONFLITOS}?limite=100`).expect(200);

      expect(idsDe(doAutorDeA.body)).toEqual([conflitoId]);
      expect(idsDe(doAutorDeB.body)).toEqual([conflitoId]);
      expect(doGremio.body).toEqual({
        dados: [],
        meta: { page: 1, limite: 100, total: 0, totalPaginas: 0 },
      });
    });

    it('Super Admin vê todos', async () => {
      const { conflitoId } = await parEmConflito();

      const { body } = await como(tokenSa, 'get', `${CONFLITOS}?limite=100`).expect(200);

      expect(idsDe(body)).toContain(conflitoId);
    });

    it('filtra por status', async () => {
      const { conflitoId } = await parEmConflito();

      const pendentes = await como(tokenAdmin, 'get', `${CONFLITOS}?status=PENDENTE`).expect(200);
      const resolvidos = await como(tokenAdmin, 'get', `${CONFLITOS}?status=RESOLVIDO`).expect(200);

      expect(idsDe(pendentes.body)).toEqual([conflitoId]);
      expect(idsDe(resolvidos.body)).toEqual([]);

      await como(tokenAdmin, 'get', `${CONFLITOS}?status=INVENTADO`).expect(400);
    });

    it('a contagem é das pendências de quem pergunta', async () => {
      await parEmConflito();

      const doAutor = await como(tokenAdmin, 'get', `${CONFLITOS}/contagem`).expect(200);
      const doGremio = await como(tokenGremio, 'get', `${CONFLITOS}/contagem`).expect(200);
      const doSa = await como(tokenSa, 'get', `${CONFLITOS}/contagem`).expect(200);

      expect(doAutor.body).toEqual({ pendentes: 1 });
      expect(doGremio.body).toEqual({ pendentes: 0 });
      expect((doSa.body as { pendentes: number }).pendentes).toBeGreaterThanOrEqual(1);
    });

    it('aluno não lista nem conta', async () => {
      await como(tokenAluno, 'get', CONFLITOS).expect(403);
      await como(tokenAluno, 'get', `${CONFLITOS}/contagem`).expect(403);
    });
  });

  describe('GET /conflitos/:id', () => {
    it('mostra os dois comunicados lado a lado, o alcance e os minutos', async () => {
      const { a, b, conflitoId } = await parEmConflito({ ...evento(3, 5) });

      const { body } = await como(tokenAdmin, 'get', `${CONFLITOS}/${conflitoId}`).expect(200);

      expect(body).toMatchObject({
        id: conflitoId,
        status: StatusConflito.PENDENTE,
        alunosAfetados: 2,
        minutosSobrepostos: 60,
        resolvidoEm: null,
        resolvidoPor: null,
        observacao: null,
        comunicadoA: {
          id: a,
          titulo: 'E2E A',
          status: StatusComunicado.PUBLICADO,
          inicioEvento: daquiA(2),
          fimEvento: daquiA(4),
          autor: { id: adminId, nome: 'Usuário ADMIN' },
        },
        comunicadoB: {
          id: b,
          titulo: 'E2E B',
          inicioEvento: daquiA(3),
          fimEvento: daquiA(5),
          autor: { id: admin2Id, nome: 'Usuário ADMIN' },
        },
      });
      expect(
        (body as { comunicadoA: { segmentos: unknown[] } }).comunicadoA.segmentos,
      ).toEqual([
        expect.objectContaining({
          cursoId,
          serie: Serie.TERCEIRO,
          turno: Turno.TARDE,
          curso: expect.objectContaining({ sigla: 'ZZC' }) as unknown,
        }),
      ]);
    });

    it('o outro autor e o Super Admin também abrem', async () => {
      const { conflitoId } = await parEmConflito();

      await como(tokenAdmin2, 'get', `${CONFLITOS}/${conflitoId}`).expect(200);
      await como(tokenSa, 'get', `${CONFLITOS}/${conflitoId}`).expect(200);
    });

    it('quem não está envolvido recebe SEM_PERMISSAO', async () => {
      const { conflitoId } = await parEmConflito();

      const { body } = await como(tokenGremio, 'get', `${CONFLITOS}/${conflitoId}`).expect(403);

      expect(body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
    });

    it('inexistente é CONFLITO_NAO_ENCONTRADO; id inválido, 400', async () => {
      const { body } = await como(tokenSa, 'get', `${CONFLITOS}/${ID_INEXISTENTE}`).expect(404);

      expect(body).toMatchObject({ codigo: 'CONFLITO_NAO_ENCONTRADO' });
      await como(tokenSa, 'get', `${CONFLITOS}/abc`).expect(400);
    });
  });

  describe('POST /conflitos/:id/autorizar-convivencia', () => {
    const autorizar = (id: string, token: string, corpoDaAutorizacao: object) =>
      como(token, 'post', `${CONFLITOS}/${id}/autorizar-convivencia`).send(
        corpoDaAutorizacao,
      );

    it('o Super Admin autoriza, com a observação e o próprio nome registrados', async () => {
      const { conflitoId } = await parEmConflito();

      const { body } = await autorizar(conflitoId, tokenSa, {
        observacao: '  Públicos se dividem entre os dois auditórios.  ',
      }).expect(200);

      expect(body).toMatchObject({
        id: conflitoId,
        status: StatusConflito.CONVIVENCIA_AUTORIZADA,
        observacao: 'Públicos se dividem entre os dois auditórios.',
        resolvidoPor: { id: saId },
      });
      expect((body as ConflitoDaApi).resolvidoEm).not.toBeNull();
    });

    it('admin, mesmo sendo autor, não autoriza', async () => {
      const { conflitoId } = await parEmConflito();

      const { body } = await autorizar(conflitoId, tokenAdmin, {
        observacao: 'Pode sim.',
      }).expect(403);

      expect(body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
      expect((await conflitoNoBanco(conflitoId)).status).toBe(StatusConflito.PENDENTE);
    });

    it.each([
      ['ausente', {}],
      ['vazia', { observacao: '' }],
      ['só espaços', { observacao: '    ' }],
    ])('observação %s é 400', async (_caso, corpoDaAutorizacao) => {
      const { conflitoId } = await parEmConflito();

      await autorizar(conflitoId, tokenSa, corpoDaAutorizacao).expect(400);

      expect((await conflitoNoBanco(conflitoId)).status).toBe(StatusConflito.PENDENTE);
    });

    it('autorizar o que já foi autorizado é TRANSICAO_INVALIDA', async () => {
      const { conflitoId } = await parEmConflito();
      await autorizar(conflitoId, tokenSa, { observacao: 'Pode.' }).expect(200);

      const { body } = await autorizar(conflitoId, tokenSa, {
        observacao: 'De novo.',
      }).expect(409);

      expect(body).toMatchObject({ codigo: 'TRANSICAO_INVALIDA' });
    });

    it('autorizar um conflito já resolvido é TRANSICAO_INVALIDA', async () => {
      const { b, conflitoId } = await parEmConflito();
      await editar(b, evento(10, 12), tokenAdmin2).expect(200);

      const { body } = await autorizar(conflitoId, tokenSa, {
        observacao: 'Tarde demais.',
      }).expect(409);

      expect(body).toMatchObject({
        codigo: 'TRANSICAO_INVALIDA',
        detalhes: { status: StatusConflito.RESOLVIDO },
      });
    });

    it('conflito inexistente é CONFLITO_NAO_ENCONTRADO', async () => {
      const { body } = await autorizar(ID_INEXISTENTE, tokenSa, {
        observacao: 'Pode.',
      }).expect(404);

      expect(body).toMatchObject({ codigo: 'CONFLITO_NAO_ENCONTRADO' });
    });
  });

  describe('reavaliação — §6.3', () => {
    it('mudar o horário para fora resolve o conflito, em nome de quem editou', async () => {
      const { b, conflitoId } = await parEmConflito();

      await editar(b, evento(10, 12), tokenAdmin2).expect(200);

      const conflito = await conflitoNoBanco(conflitoId);
      expect(conflito).toMatchObject({
        status: StatusConflito.RESOLVIDO,
        resolvidoPorId: admin2Id,
      });
      expect(conflito.resolvidoEm).not.toBeNull();
    });

    it('mudar o público para fora também resolve', async () => {
      const { a, conflitoId } = await parEmConflito();

      await editar(a, {
        segmentos: [{ cursoId, serie: Serie.PRIMEIRO, turno: Turno.MANHA }],
      }).expect(200);

      expect((await conflitoNoBanco(conflitoId)).status).toBe(StatusConflito.RESOLVIDO);
    });

    it('editar só o título não pede confirmação de novo nem resolve nada', async () => {
      const { b, conflitoId } = await parEmConflito();

      await editar(b, { titulo: 'E2E B corrigido' }, tokenAdmin2).expect(200);

      expect((await conflitoNoBanco(conflitoId)).status).toBe(StatusConflito.PENDENTE);
    });

    it('edição que continua em conflito atualiza o alcance', async () => {
      const a = await publicado({
        titulo: 'E2E A',
        segmentos: [{ cursoId, serie: null, turno: null }],
      });
      const b = await criar(
        { titulo: 'E2E B', segmentos: [{ cursoId, serie: null, turno: null }] },
        tokenAdmin2,
      );
      await publicar(b, [a], tokenAdmin2).expect(200);
      const antes = await amb.prisma.conflito.findFirstOrThrow({
        where: { comunicadoAId: a, comunicadoBId: b },
      });
      expect(antes.alunosAfetados).toBe(3);

      await editar(b, { segmentos: [TERCEIRO_TARDE()] }, tokenAdmin2).expect(200);

      expect(await conflitoNoBanco(antes.id)).toMatchObject({
        status: StatusConflito.PENDENTE,
        alunosAfetados: 2,
      });
    });

    it('edição de publicado que cria sobreposição nova é 409 até ser confirmada', async () => {
      const a = await publicado({ titulo: 'E2E A', ...evento(2, 4) });
      const c = await publicado({ titulo: 'E2E C', ...evento(10, 12) }, tokenAdmin2);

      const { body } = await editar(c, evento(3, 5), tokenAdmin2).expect(409);

      expect(body).toMatchObject({ codigo: 'CONFLITO_DE_AGENDA' });
      expect(choquesDe(body).map((choque) => choque.comunicadoId)).toEqual([a]);
      // Nada mudou: o 409 vem antes de qualquer escrita.
      const intacto = await amb.prisma.comunicado.findUniqueOrThrow({ where: { id: c } });
      expect(intacto.inicioEvento?.toISOString()).toBe(daquiA(10));

      await editar(c, { ...evento(3, 5), confirmarConflitos: [a] }, tokenAdmin2).expect(200);

      const conflito = await amb.prisma.conflito.findFirstOrThrow({
        where: { comunicadoAId: a, comunicadoBId: c },
      });
      expect(conflito.status).toBe(StatusConflito.PENDENTE);
    });

    it('edição de rascunho nunca responde 409: a detecção é só na publicação', async () => {
      await publicado({ titulo: 'E2E A' });
      const rascunho = await criar({ titulo: 'E2E Rascunho', ...evento(10, 12) });

      await editar(rascunho, evento(2, 4)).expect(200);
    });

    it.each([
      ['despublicar', 'post', (id: string) => `${COMUNICADOS}/${id}/despublicar`, 200],
      ['arquivar', 'post', (id: string) => `${COMUNICADOS}/${id}/arquivar`, 200],
      ['excluir', 'delete', (id: string) => `${COMUNICADOS}/${id}`, 204],
    ] as const)('%s um dos dois resolve o conflito', async (_acao, metodo, rota, status) => {
      const { a, conflitoId } = await parEmConflito();

      await request(amb.servidor)
        [metodo](rota(a))
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(status);

      expect(await conflitoNoBanco(conflitoId)).toMatchObject({
        status: StatusConflito.RESOLVIDO,
        resolvidoPorId: adminId,
      });
    });

    it('par resolvido que volta a se sobrepor pede confirmação e reusa o registro', async () => {
      const { a, b, conflitoId } = await parEmConflito();
      await como(tokenAdmin2, 'post', `${COMUNICADOS}/${b}/despublicar`).expect(200);
      expect((await conflitoNoBanco(conflitoId)).status).toBe(StatusConflito.RESOLVIDO);

      await publicar(b, undefined, tokenAdmin2).expect(409);
      await publicar(b, [a], tokenAdmin2).expect(200);

      expect(
        await amb.prisma.conflito.count({
          where: { OR: [{ comunicadoAId: b }, { comunicadoBId: b }] },
        }),
      ).toBe(1);
      expect(await conflitoNoBanco(conflitoId)).toMatchObject({
        status: StatusConflito.PENDENTE,
        resolvidoEm: null,
        resolvidoPorId: null,
      });
    });

    describe('com a convivência autorizada', () => {
      async function parAutorizado() {
        const par = await parEmConflito();
        await como(tokenSa, 'post', `${CONFLITOS}/${par.conflitoId}/autorizar-convivencia`)
          .send({ observacao: 'Podem coexistir.' })
          .expect(200);
        return par;
      }

      it('mudar o horário e continuar sobreposto não pede confirmação de novo', async () => {
        const { b, conflitoId } = await parAutorizado();

        await editar(b, evento(3, 5), tokenAdmin2).expect(200);

        expect(await conflitoNoBanco(conflitoId)).toMatchObject({
          status: StatusConflito.CONVIVENCIA_AUTORIZADA,
          observacao: 'Podem coexistir.',
        });
      });

      it('deixar de se sobrepor não rebaixa a autorização para RESOLVIDO', async () => {
        const { b, conflitoId } = await parAutorizado();

        await editar(b, evento(10, 12), tokenAdmin2).expect(200);

        expect((await conflitoNoBanco(conflitoId)).status).toBe(
          StatusConflito.CONVIVENCIA_AUTORIZADA,
        );
      });

      it('não entra mais na contagem de pendências', async () => {
        await parAutorizado();

        const { body } = await como(tokenAdmin, 'get', `${CONFLITOS}/contagem`).expect(200);

        expect(body).toEqual({ pendentes: 0 });
      });
    });
  });
});
