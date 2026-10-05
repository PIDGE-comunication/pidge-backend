import {
  NivelObrig,
  Papel,
  Serie,
  StatusComunicado,
  StatusSolicitacao,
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
const AUTORIZACOES = '/api/v1/autorizacoes';
const ANO = 2026;
const HORA = 3_600_000;

const EMAIL_SA = 'e2e.aut.sa@pidge.test';
const EMAIL_ADMIN = 'e2e.aut.admin@pidge.test';
const EMAIL_GREMIO = 'e2e.aut.gremio@pidge.test';
const EMAIL_GREMIO2 = 'e2e.aut.gremio2@pidge.test';
const EMAIL_ALUNO = 'e2e.aut.aluno@pidge.test';

const ID_INEXISTENTE = '00000000-0000-4000-8000-000000000000';

const BASE = Date.now();
const daquiA = (horas: number): string => new Date(BASE + horas * HORA).toISOString();

interface SolicitacaoDaApi {
  id: string;
  status: StatusSolicitacao;
  parecer: string | null;
  solicitadoEm: string;
  revisadoEm: string | null;
  solicitante: { id: string; nome: string };
  revisor: { id: string; nome: string } | null;
  comunicado: { id: string; titulo: string; status: StatusComunicado; autor: { id: string } };
}

interface DetalheDaApi extends SolicitacaoDaApi {
  preview: { id: string; corpo: string; segmentos: unknown[] } | null;
  conflitos: { comunicadoId: string; minutosSobrepostos: number }[];
}

describe('Autorizações do grêmio (e2e)', () => {
  let amb: Ambiente;
  let tokenSa: string;
  let tokenAdmin: string;
  let tokenGremio: string;
  let tokenGremio2: string;
  let tokenAluno: string;
  let cursoId: string;
  let saId: string;
  let gremioId: string;
  let gremio2Id: string;

  beforeAll(async () => {
    amb = await subirAplicacao();
    await limparDadosDeTeste(amb.prisma);

    const curso = await amb.prisma.curso.create({
      data: { nome: 'E2E Curso Autorizações', sigla: 'ZZT' },
    });
    cursoId = curso.id;

    saId = await criarUsuario(amb.prisma, EMAIL_SA, Papel.SUPER_ADMIN);
    await criarUsuario(amb.prisma, EMAIL_ADMIN, Papel.ADMIN);
    gremioId = await criarUsuario(amb.prisma, EMAIL_GREMIO, Papel.GREMIO);
    gremio2Id = await criarUsuario(amb.prisma, EMAIL_GREMIO2, Papel.GREMIO);

    const alunoId = await criarUsuario(amb.prisma, EMAIL_ALUNO, Papel.ALUNO, 'ZZT9001');
    await amb.prisma.perfilAluno.create({
      data: {
        usuarioId: alunoId,
        anoLetivo: ANO,
        cursoId,
        serie: Serie.TERCEIRO,
        turno: Turno.TARDE,
      },
    });

    tokenSa = await autenticar(amb.servidor, EMAIL_SA);
    tokenAdmin = await autenticar(amb.servidor, EMAIL_ADMIN);
    tokenGremio = await autenticar(amb.servidor, EMAIL_GREMIO);
    tokenGremio2 = await autenticar(amb.servidor, EMAIL_GREMIO2);
    tokenAluno = await autenticar(amb.servidor, EMAIL_ALUNO);
  });

  afterAll(async () => {
    await limparDadosDeTeste(amb.prisma);
    await amb.app.close();
  });

  afterEach(async () => {
    // As solicitações saem junto, pela cascata.
    await amb.prisma.comunicado.deleteMany({
      where: { titulo: { startsWith: 'E2E ' } },
    });
  });

  const como = (
    token: string,
    metodo: 'get' | 'post' | 'patch' | 'delete',
    caminho: string,
  ) => request(amb.servidor)[metodo](caminho).set('Authorization', `Bearer ${token}`);

  /** Rascunho para o 3º tarde do curso de teste, com evento das 2h às 4h. */
  async function rascunho(
    token = tokenGremio,
    extra: Record<string, unknown> = {},
  ): Promise<string> {
    const { body } = await como(token, 'post', COMUNICADOS)
      .send({
        titulo: 'E2E Festa do grêmio',
        corpo: '## Programação',
        nivel: NivelObrig.OPCIONAL,
        inicioExibicao: daquiA(-24),
        fimExibicao: daquiA(72),
        inicioEvento: daquiA(2),
        fimEvento: daquiA(4),
        segmentos: [{ cursoId, serie: Serie.TERCEIRO, turno: Turno.TARDE }],
        ...extra,
      })
      .expect(201);

    return (body as { id: string }).id;
  }

  async function solicitar(
    comunicadoId: string,
    token = tokenGremio,
  ): Promise<SolicitacaoDaApi> {
    const { body } = await como(
      token,
      'post',
      `${COMUNICADOS}/${comunicadoId}/autorizacao`,
    ).expect(201);

    return body as SolicitacaoDaApi;
  }

  /** Rascunho do grêmio já na fila do Super Admin. */
  async function naFila(): Promise<{ comunicadoId: string; solicitacaoId: string }> {
    const comunicadoId = await rascunho();
    const solicitacao = await solicitar(comunicadoId);
    return { comunicadoId, solicitacaoId: solicitacao.id };
  }

  const statusDoComunicado = async (id: string): Promise<StatusComunicado> =>
    (await amb.prisma.comunicado.findUniqueOrThrow({ where: { id } })).status;

  const historicoDe = (comunicadoId: string) =>
    amb.prisma.solicitacaoAutorizacao.findMany({
      where: { comunicadoId },
      orderBy: { solicitadoEm: 'asc' },
    });

  describe('POST /comunicados/:id/autorizacao', () => {
    it('leva o rascunho para a fila e devolve a solicitação', async () => {
      const comunicadoId = await rascunho();

      const solicitacao = await solicitar(comunicadoId);

      expect(solicitacao).toMatchObject({
        status: StatusSolicitacao.PENDENTE,
        parecer: null,
        revisadoEm: null,
        revisor: null,
        solicitante: { id: gremioId },
        comunicado: {
          id: comunicadoId,
          titulo: 'E2E Festa do grêmio',
          status: StatusComunicado.AGUARDANDO_AUTORIZACAO,
          autor: { id: gremioId },
        },
      });
      expect(await statusDoComunicado(comunicadoId)).toBe(
        StatusComunicado.AGUARDANDO_AUTORIZACAO,
      );
    });

    it('outro membro do grêmio solicita, e é ele quem fica como solicitante', async () => {
      const comunicadoId = await rascunho(tokenGremio);

      const solicitacao = await solicitar(comunicadoId, tokenGremio2);

      expect(solicitacao.solicitante.id).toBe(gremio2Id);
      expect(solicitacao.comunicado.autor.id).toBe(gremioId);
    });

    it('comunicado de Admin não passa por autorização', async () => {
      const doAdmin = await rascunho(tokenAdmin);

      const { body } = await como(
        tokenGremio,
        'post',
        `${COMUNICADOS}/${doAdmin}/autorizacao`,
      ).expect(403);

      expect(body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
      expect(await statusDoComunicado(doAdmin)).toBe(StatusComunicado.RASCUNHO);
    });

    it('só o grêmio solicita: Admin, Super Admin e aluno recebem SEM_PERMISSAO', async () => {
      const comunicadoId = await rascunho();

      for (const token of [tokenAdmin, tokenSa, tokenAluno]) {
        const { body } = await como(
          token,
          'post',
          `${COMUNICADOS}/${comunicadoId}/autorizacao`,
        ).expect(403);

        expect(body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
      }
    });

    it('solicitar duas vezes é TRANSICAO_INVALIDA', async () => {
      const { comunicadoId } = await naFila();

      const { body } = await como(
        tokenGremio,
        'post',
        `${COMUNICADOS}/${comunicadoId}/autorizacao`,
      ).expect(409);

      expect(body).toMatchObject({ codigo: 'TRANSICAO_INVALIDA' });
      expect(await historicoDe(comunicadoId)).toHaveLength(1);
    });

    it('comunicado inexistente é 404', async () => {
      const { body } = await como(
        tokenGremio,
        'post',
        `${COMUNICADOS}/${ID_INEXISTENTE}/autorizacao`,
      ).expect(404);

      expect(body).toMatchObject({ codigo: 'COMUNICADO_NAO_ENCONTRADO' });
    });

    it('enquanto aguarda, o comunicado não é editado nem publicado', async () => {
      const { comunicadoId } = await naFila();

      const edicao = await como(tokenGremio, 'patch', `${COMUNICADOS}/${comunicadoId}`)
        .send({ titulo: 'E2E Outro título' })
        .expect(409);
      const publicacao = await como(
        tokenGremio,
        'post',
        `${COMUNICADOS}/${comunicadoId}/publicar`,
      )
        .send({})
        .expect(403);

      expect(edicao.body).toMatchObject({ codigo: 'TRANSICAO_INVALIDA' });
      expect(publicacao.body).toMatchObject({ codigo: 'AGUARDANDO_AUTORIZACAO' });
    });
  });

  describe('DELETE /comunicados/:id/autorizacao', () => {
    it('quem solicitou cancela: volta a RASCUNHO e a solicitação fica no histórico', async () => {
      const { comunicadoId, solicitacaoId } = await naFila();

      await como(tokenGremio, 'delete', `${COMUNICADOS}/${comunicadoId}/autorizacao`).expect(204);

      expect(await statusDoComunicado(comunicadoId)).toBe(StatusComunicado.RASCUNHO);
      expect(await historicoDe(comunicadoId)).toEqual([
        expect.objectContaining({
          id: solicitacaoId,
          status: StatusSolicitacao.CANCELADA,
        }),
      ]);
    });

    it('outro membro do grêmio não cancela a solicitação alheia', async () => {
      const { comunicadoId } = await naFila();

      const { body } = await como(
        tokenGremio2,
        'delete',
        `${COMUNICADOS}/${comunicadoId}/autorizacao`,
      ).expect(403);

      expect(body).toMatchObject({ codigo: 'NAO_E_AUTOR' });
      expect(await statusDoComunicado(comunicadoId)).toBe(
        StatusComunicado.AGUARDANDO_AUTORIZACAO,
      );
    });

    it('sem solicitação pendente, é TRANSICAO_INVALIDA', async () => {
      const comunicadoId = await rascunho();

      const { body } = await como(
        tokenGremio,
        'delete',
        `${COMUNICADOS}/${comunicadoId}/autorizacao`,
      ).expect(409);

      expect(body).toMatchObject({ codigo: 'TRANSICAO_INVALIDA' });
    });

    it('depois de aprovada, não há mais o que cancelar', async () => {
      const { comunicadoId, solicitacaoId } = await naFila();
      await como(tokenSa, 'post', `${AUTORIZACOES}/${solicitacaoId}/aprovar`).send({}).expect(200);

      await como(tokenGremio, 'delete', `${COMUNICADOS}/${comunicadoId}/autorizacao`).expect(409);

      expect(await statusDoComunicado(comunicadoId)).toBe(StatusComunicado.AUTORIZADO);
    });

    it('excluir o comunicado que está na fila cancela a solicitação', async () => {
      const { comunicadoId, solicitacaoId } = await naFila();

      await como(tokenGremio, 'delete', `${COMUNICADOS}/${comunicadoId}`).expect(204);

      const solicitacao = await amb.prisma.solicitacaoAutorizacao.findUniqueOrThrow({
        where: { id: solicitacaoId },
      });
      expect(solicitacao.status).toBe(StatusSolicitacao.CANCELADA);
    });
  });

  describe('GET /autorizacoes e /autorizacoes/contagem', () => {
    const idsDe = (body: unknown): string[] =>
      (body as { dados: SolicitacaoDaApi[] }).dados.map((s) => s.id);

    it('é a fila do Super Admin, por ordem de chegada', async () => {
      const primeira = await solicitar(await rascunho(tokenGremio, { titulo: 'E2E Primeira' }));
      const segunda = await solicitar(await rascunho(tokenGremio, { titulo: 'E2E Segunda' }));

      const { body } = await como(
        tokenSa,
        'get',
        `${AUTORIZACOES}?solicitanteId=${gremioId}`,
      ).expect(200);

      expect(idsDe(body)).toEqual([primeira.id, segunda.id]);
      expect((body as { meta: unknown }).meta).toEqual({
        page: 1,
        limite: 20,
        total: 2,
        totalPaginas: 1,
      });

      const invertida = await como(
        tokenSa,
        'get',
        `${AUTORIZACOES}?solicitanteId=${gremioId}&ordem=desc`,
      ).expect(200);
      expect(idsDe(invertida.body)).toEqual([segunda.id, primeira.id]);
    });

    it('filtra por status, solicitante e período', async () => {
      const pendente = await solicitar(await rascunho(tokenGremio, { titulo: 'E2E Pendente' }));
      const aprovada = await solicitar(await rascunho(tokenGremio, { titulo: 'E2E Aprovada' }));
      await como(tokenSa, 'post', `${AUTORIZACOES}/${aprovada.id}/aprovar`).send({}).expect(200);
      const doOutro = await solicitar(
        await rascunho(tokenGremio2, { titulo: 'E2E Do outro' }),
        tokenGremio2,
      );

      const filtro = async (consulta: string): Promise<string[]> =>
        idsDe((await como(tokenSa, 'get', `${AUTORIZACOES}?${consulta}`).expect(200)).body);

      expect(await filtro(`solicitanteId=${gremioId}&status=PENDENTE`)).toEqual([pendente.id]);
      expect(await filtro(`solicitanteId=${gremioId}&status=APROVADA`)).toEqual([aprovada.id]);
      expect(await filtro(`solicitanteId=${gremio2Id}`)).toEqual([doOutro.id]);

      const amanha = encodeURIComponent(new Date(Date.now() + 24 * HORA).toISOString());
      const ontem = encodeURIComponent(new Date(Date.now() - 24 * HORA).toISOString());
      expect(await filtro(`solicitanteId=${gremioId}&de=${amanha}`)).toEqual([]);
      expect(await filtro(`solicitanteId=${gremioId}&de=${ontem}&ate=${amanha}`)).toEqual([
        pendente.id,
        aprovada.id,
      ]);

      await como(tokenSa, 'get', `${AUTORIZACOES}?status=INVENTADO`).expect(400);
    });

    it('a contagem é das pendentes', async () => {
      const antes = (await como(tokenSa, 'get', `${AUTORIZACOES}/contagem`).expect(200))
        .body as { pendentes: number };

      const { solicitacaoId } = await naFila();
      await naFila();

      const comDuas = await como(tokenSa, 'get', `${AUTORIZACOES}/contagem`).expect(200);
      expect(comDuas.body).toEqual({ pendentes: antes.pendentes + 2 });

      await como(tokenSa, 'post', `${AUTORIZACOES}/${solicitacaoId}/recusar`)
        .send({ parecer: 'Falta o local.' })
        .expect(200);

      const comUma = await como(tokenSa, 'get', `${AUTORIZACOES}/contagem`).expect(200);
      expect(comUma.body).toEqual({ pendentes: antes.pendentes + 1 });
    });

    it('só o Super Admin vê a fila e a contagem', async () => {
      for (const token of [tokenGremio, tokenAdmin, tokenAluno]) {
        await como(token, 'get', AUTORIZACOES).expect(403);
        await como(token, 'get', `${AUTORIZACOES}/contagem`).expect(403);
      }
    });
  });

  describe('GET /autorizacoes/:id', () => {
    it('traz a solicitação, o comunicado inteiro e os conflitos que a publicação encontraria', async () => {
      // Um comunicado do Admin já publicado no mesmo horário e para o mesmo público.
      const doAdmin = await rascunho(tokenAdmin, { titulo: 'E2E Reunião de pais' });
      await como(tokenAdmin, 'post', `${COMUNICADOS}/${doAdmin}/publicar`).send({}).expect(200);

      const { comunicadoId, solicitacaoId } = await naFila();

      const { body } = await como(tokenSa, 'get', `${AUTORIZACOES}/${solicitacaoId}`).expect(200);
      const detalhe = body as DetalheDaApi;

      expect(detalhe).toMatchObject({
        id: solicitacaoId,
        status: StatusSolicitacao.PENDENTE,
        solicitante: { id: gremioId },
        comunicado: { id: comunicadoId, status: StatusComunicado.AGUARDANDO_AUTORIZACAO },
        preview: { id: comunicadoId, corpo: '## Programação' },
      });
      expect(detalhe.preview?.segmentos).toHaveLength(1);
      expect(detalhe.conflitos).toEqual([
        expect.objectContaining({ comunicadoId: doAdmin, minutosSobrepostos: 120 }),
      ]);
      expect(detalhe.comunicado).not.toHaveProperty('anoLetivo');
      expect(detalhe.comunicado).not.toHaveProperty('segmentos');
    });

    it('sem conflito, a lista vem vazia', async () => {
      const { solicitacaoId } = await naFila();

      const { body } = await como(tokenSa, 'get', `${AUTORIZACOES}/${solicitacaoId}`).expect(200);

      expect((body as DetalheDaApi).conflitos).toEqual([]);
    });

    it('quem solicitou e o autor do comunicado abrem; outro membro do grêmio, não', async () => {
      const comunicadoId = await rascunho(tokenGremio);
      const solicitacao = await solicitar(comunicadoId, tokenGremio2);

      await como(tokenGremio2, 'get', `${AUTORIZACOES}/${solicitacao.id}`).expect(200);
      await como(tokenGremio, 'get', `${AUTORIZACOES}/${solicitacao.id}`).expect(200);

      const propria = await naFila();
      const { body } = await como(
        tokenGremio2,
        'get',
        `${AUTORIZACOES}/${propria.solicitacaoId}`,
      ).expect(403);
      expect(body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
    });

    it('Admin e aluno não abrem', async () => {
      const { solicitacaoId } = await naFila();

      await como(tokenAdmin, 'get', `${AUTORIZACOES}/${solicitacaoId}`).expect(403);
      await como(tokenAluno, 'get', `${AUTORIZACOES}/${solicitacaoId}`).expect(403);
    });

    it('inexistente é AUTORIZACAO_NAO_ENCONTRADA; id inválido, 400', async () => {
      const { body } = await como(tokenSa, 'get', `${AUTORIZACOES}/${ID_INEXISTENTE}`).expect(404);

      expect(body).toMatchObject({ codigo: 'AUTORIZACAO_NAO_ENCONTRADA' });
      await como(tokenSa, 'get', `${AUTORIZACOES}/abc`).expect(400);
    });
  });

  describe('POST /autorizacoes/:id/aprovar', () => {
    it('leva a AUTORIZADO sem publicar, e guarda a observação em parecer', async () => {
      const { comunicadoId, solicitacaoId } = await naFila();

      const { body } = await como(tokenSa, 'post', `${AUTORIZACOES}/${solicitacaoId}/aprovar`)
        .send({ observacao: '  Pode publicar na segunda.  ' })
        .expect(200);

      expect(body).toMatchObject({
        id: solicitacaoId,
        status: StatusSolicitacao.APROVADA,
        parecer: 'Pode publicar na segunda.',
        revisor: { id: saId },
        comunicado: { id: comunicadoId, status: StatusComunicado.AUTORIZADO },
      });
      expect((body as SolicitacaoDaApi).revisadoEm).not.toBeNull();

      const comunicado = await amb.prisma.comunicado.findUniqueOrThrow({
        where: { id: comunicadoId },
      });
      expect(comunicado.status).toBe(StatusComunicado.AUTORIZADO);
      expect(comunicado.publicadoEm).toBeNull();
    });

    it('a observação é opcional', async () => {
      const { solicitacaoId } = await naFila();

      const { body } = await como(tokenSa, 'post', `${AUTORIZACOES}/${solicitacaoId}/aprovar`)
        .send({})
        .expect(200);

      expect(body).toMatchObject({ status: StatusSolicitacao.APROVADA, parecer: null });
    });

    it('depois de aprovado, o grêmio publica', async () => {
      const { comunicadoId, solicitacaoId } = await naFila();
      await como(tokenSa, 'post', `${AUTORIZACOES}/${solicitacaoId}/aprovar`).send({}).expect(200);

      const { body } = await como(tokenGremio, 'post', `${COMUNICADOS}/${comunicadoId}/publicar`)
        .send({})
        .expect(200);

      expect((body as { status: string }).status).toBe(StatusComunicado.PUBLICADO);
    });

    it('editar depois de aprovado invalida a autorização (§5.6)', async () => {
      const { comunicadoId, solicitacaoId } = await naFila();
      await como(tokenSa, 'post', `${AUTORIZACOES}/${solicitacaoId}/aprovar`).send({}).expect(200);

      await como(tokenGremio, 'patch', `${COMUNICADOS}/${comunicadoId}`)
        .send({ titulo: 'E2E Outro texto' })
        .expect(200);

      expect(await statusDoComunicado(comunicadoId)).toBe(StatusComunicado.RASCUNHO);

      const publicacao = await como(
        tokenGremio,
        'post',
        `${COMUNICADOS}/${comunicadoId}/publicar`,
      )
        .send({})
        .expect(403);
      expect(publicacao.body).toMatchObject({ codigo: 'AGUARDANDO_AUTORIZACAO' });

      // Precisa pedir de novo; a aprovação antiga fica só como histórico.
      await solicitar(comunicadoId);
      expect((await historicoDe(comunicadoId)).map((s) => s.status)).toEqual([
        StatusSolicitacao.APROVADA,
        StatusSolicitacao.PENDENTE,
      ]);
    });

    it('aprovar de novo é TRANSICAO_INVALIDA', async () => {
      const { solicitacaoId } = await naFila();
      await como(tokenSa, 'post', `${AUTORIZACOES}/${solicitacaoId}/aprovar`).send({}).expect(200);

      const { body } = await como(tokenSa, 'post', `${AUTORIZACOES}/${solicitacaoId}/aprovar`)
        .send({})
        .expect(409);

      expect(body).toMatchObject({
        codigo: 'TRANSICAO_INVALIDA',
        detalhes: { status: StatusSolicitacao.APROVADA },
      });
    });

    it('só o Super Admin aprova', async () => {
      const { comunicadoId, solicitacaoId } = await naFila();

      for (const token of [tokenGremio, tokenAdmin, tokenAluno]) {
        await como(token, 'post', `${AUTORIZACOES}/${solicitacaoId}/aprovar`).send({}).expect(403);
      }

      expect(await statusDoComunicado(comunicadoId)).toBe(
        StatusComunicado.AGUARDANDO_AUTORIZACAO,
      );
    });

    it('solicitação inexistente é AUTORIZACAO_NAO_ENCONTRADA', async () => {
      const { body } = await como(tokenSa, 'post', `${AUTORIZACOES}/${ID_INEXISTENTE}/aprovar`)
        .send({})
        .expect(404);

      expect(body).toMatchObject({ codigo: 'AUTORIZACAO_NAO_ENCONTRADA' });
    });
  });

  describe('POST /autorizacoes/:id/recusar', () => {
    it('leva a REJEITADO, com o parecer', async () => {
      const { comunicadoId, solicitacaoId } = await naFila();

      const { body } = await como(tokenSa, 'post', `${AUTORIZACOES}/${solicitacaoId}/recusar`)
        .send({ parecer: 'Falta informar o local.' })
        .expect(200);

      expect(body).toMatchObject({
        status: StatusSolicitacao.RECUSADA,
        parecer: 'Falta informar o local.',
        revisor: { id: saId },
        comunicado: { id: comunicadoId, status: StatusComunicado.REJEITADO },
      });
    });

    it.each([
      ['ausente', {}],
      ['vazio', { parecer: '' }],
      ['só espaços', { parecer: '     ' }],
    ])('parecer %s é 400 e nada muda', async (_caso, corpo) => {
      const { comunicadoId, solicitacaoId } = await naFila();

      await como(tokenSa, 'post', `${AUTORIZACOES}/${solicitacaoId}/recusar`)
        .send(corpo)
        .expect(400);

      expect(await statusDoComunicado(comunicadoId)).toBe(
        StatusComunicado.AGUARDANDO_AUTORIZACAO,
      );
    });

    it('o grêmio edita o recusado e reenvia: nova solicitação, histórico preservado', async () => {
      const { comunicadoId, solicitacaoId } = await naFila();
      await como(tokenSa, 'post', `${AUTORIZACOES}/${solicitacaoId}/recusar`)
        .send({ parecer: 'Falta informar o local.' })
        .expect(200);

      // Recusado não é reenviado como está: precisa passar pela edição.
      await como(tokenGremio, 'post', `${COMUNICADOS}/${comunicadoId}/autorizacao`).expect(409);

      await como(tokenGremio, 'patch', `${COMUNICADOS}/${comunicadoId}`)
        .send({ local: 'Quadra coberta' })
        .expect(200);
      expect(await statusDoComunicado(comunicadoId)).toBe(StatusComunicado.RASCUNHO);

      const nova = await solicitar(comunicadoId);

      expect(nova.id).not.toBe(solicitacaoId);
      expect(await historicoDe(comunicadoId)).toEqual([
        expect.objectContaining({
          id: solicitacaoId,
          status: StatusSolicitacao.RECUSADA,
          parecer: 'Falta informar o local.',
        }),
        expect.objectContaining({ id: nova.id, status: StatusSolicitacao.PENDENTE }),
      ]);
    });

    it('recusado não é publicado', async () => {
      const { comunicadoId, solicitacaoId } = await naFila();
      await como(tokenSa, 'post', `${AUTORIZACOES}/${solicitacaoId}/recusar`)
        .send({ parecer: 'Não.' })
        .expect(200);

      const { body } = await como(tokenGremio, 'post', `${COMUNICADOS}/${comunicadoId}/publicar`)
        .send({})
        .expect(403);

      expect(body).toMatchObject({ codigo: 'AGUARDANDO_AUTORIZACAO' });
    });

    it('recusar o que já foi revisado é TRANSICAO_INVALIDA; inexistente, 404', async () => {
      const { solicitacaoId } = await naFila();
      await como(tokenSa, 'post', `${AUTORIZACOES}/${solicitacaoId}/aprovar`).send({}).expect(200);

      const revisada = await como(tokenSa, 'post', `${AUTORIZACOES}/${solicitacaoId}/recusar`)
        .send({ parecer: 'Mudei de ideia.' })
        .expect(409);
      expect(revisada.body).toMatchObject({ codigo: 'TRANSICAO_INVALIDA' });

      const inexistente = await como(tokenSa, 'post', `${AUTORIZACOES}/${ID_INEXISTENTE}/recusar`)
        .send({ parecer: 'Não.' })
        .expect(404);
      expect(inexistente.body).toMatchObject({ codigo: 'AUTORIZACAO_NAO_ENCONTRADA' });
    });

    it('só o Super Admin recusa', async () => {
      const { solicitacaoId } = await naFila();

      for (const token of [tokenGremio, tokenAdmin]) {
        await como(token, 'post', `${AUTORIZACOES}/${solicitacaoId}/recusar`)
          .send({ parecer: 'Não.' })
          .expect(403);
      }
    });
  });
});
