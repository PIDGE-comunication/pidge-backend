import { NivelObrig, Papel, Serie, StatusConflito, Turno } from '@prisma/client';
import request from 'supertest';

import {
  Ambiente,
  autenticar,
  criarUsuario,
  limparDadosDeTeste,
  subirAplicacao,
} from './ambiente';

const COMUNICADOS = '/api/v1/comunicados';
const NOTIFICACOES = '/api/v1/notificacoes';
const CONFLITOS = '/api/v1/conflitos';
const AUTORIZACOES = '/api/v1/autorizacoes';
const ANO = 2026;
const HORA = 3_600_000;

const EMAIL_SA = 'e2e.not.sa@pidge.test';
const EMAIL_ADMIN = 'e2e.not.admin@pidge.test';
const EMAIL_ADMIN2 = 'e2e.not.admin2@pidge.test';
const EMAIL_GREMIO = 'e2e.not.gremio@pidge.test';
const EMAIL_GREMIO2 = 'e2e.not.gremio2@pidge.test';
const EMAIL_ALUNO = 'e2e.not.aluno@pidge.test';
const EMAIL_ALUNO_FORA = 'e2e.not.aluno.fora@pidge.test';

const ID_INEXISTENTE = '00000000-0000-4000-8000-000000000000';
const JUSTIFICATIVA = 'Consulta médica marcada.';

const BASE = Date.now();
const daquiA = (horas: number): string => new Date(BASE + horas * HORA).toISOString();
const evento = (inicio: number, fim: number) => ({
  inicioEvento: daquiA(inicio),
  fimEvento: daquiA(fim),
});

interface NotificacaoDaApi {
  id: string;
  tipo: string;
  titulo: string;
  mensagem: string;
  linkRelativo: string | null;
  lidaEm: string | null;
  criadoEm: string;
}

describe('Notificações (e2e)', () => {
  let amb: Ambiente;
  let tokenSa: string;
  let tokenAdmin: string;
  let tokenAdmin2: string;
  let tokenGremio: string;
  let tokenGremio2: string;
  let tokenAluno: string;
  let tokenAlunoFora: string;
  let cursoId: string;

  beforeAll(async () => {
    amb = await subirAplicacao();
    await limparDadosDeTeste(amb.prisma);

    const curso = await amb.prisma.curso.create({
      data: { nome: 'E2E Curso Notificações', sigla: 'ZZN' },
    });
    cursoId = curso.id;

    await criarUsuario(amb.prisma, EMAIL_SA, Papel.SUPER_ADMIN);
    await criarUsuario(amb.prisma, EMAIL_ADMIN, Papel.ADMIN);
    await criarUsuario(amb.prisma, EMAIL_ADMIN2, Papel.ADMIN);
    await criarUsuario(amb.prisma, EMAIL_GREMIO, Papel.GREMIO);
    await criarUsuario(amb.prisma, EMAIL_GREMIO2, Papel.GREMIO);
    await matricular(EMAIL_ALUNO, 'ZZN9001', Serie.TERCEIRO, Turno.TARDE);
    await matricular(EMAIL_ALUNO_FORA, 'ZZN9002', Serie.PRIMEIRO, Turno.MANHA);

    tokenSa = await autenticar(amb.servidor, EMAIL_SA);
    tokenAdmin = await autenticar(amb.servidor, EMAIL_ADMIN);
    tokenAdmin2 = await autenticar(amb.servidor, EMAIL_ADMIN2);
    tokenGremio = await autenticar(amb.servidor, EMAIL_GREMIO);
    tokenGremio2 = await autenticar(amb.servidor, EMAIL_GREMIO2);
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
    // Cada teste começa com as caixas de entrada dos usuários de teste vazias.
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

  /** Rascunho para o 3º tarde do curso de teste, das 2h às 4h. */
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

  async function caixaDe(token: string, consulta = ''): Promise<NotificacaoDaApi[]> {
    const { body } = await como(
      token,
      'get',
      `${NOTIFICACOES}?limite=100${consulta}`,
    ).expect(200);

    return (body as { dados: NotificacaoDaApi[] }).dados;
  }

  async function naoLidasDe(token: string): Promise<number> {
    const { body } = await como(token, 'get', `${NOTIFICACOES}/contagem`).expect(200);
    return (body as { naoLidas: number }).naoLidas;
  }

  /** A publicado pelo admin 1, B por cima pelo admin 2. Devolve o id do conflito. */
  async function parEmConflito(): Promise<{ a: string; b: string; conflitoId: string }> {
    const a = await publicado(tokenAdmin, { titulo: 'E2E Reunião' });
    const b = await criar(tokenAdmin2, { titulo: 'E2E Palestra' });
    await publicar(tokenAdmin2, b, [a]).expect(200);

    const conflito = await amb.prisma.conflito.findFirstOrThrow({
      where: { comunicadoAId: a, comunicadoBId: b },
    });

    return { a, b, conflitoId: conflito.id };
  }

  describe('COMUNICADO_OBRIGATORIO', () => {
    it('publicar um obrigatório avisa os alunos do segmento, e só eles', async () => {
      const id = await publicado(tokenAdmin, {
        titulo: 'E2E Simulado',
        nivel: NivelObrig.OBRIGATORIO,
      });

      expect(await caixaDe(tokenAluno)).toEqual([
        expect.objectContaining({
          tipo: 'COMUNICADO_OBRIGATORIO',
          titulo: 'Novo comunicado obrigatório',
          mensagem: '"E2E Simulado" entrou na sua agenda.',
          linkRelativo: `/comunicados/${id}`,
          lidaEm: null,
        }),
      ]);
      expect(await caixaDe(tokenAlunoFora)).toEqual([]);
      expect(await naoLidasDe(tokenAluno)).toBe(1);
    });

    it.each([NivelObrig.OPCIONAL, NivelObrig.INFORMATIVO])(
      'publicar %s não avisa ninguém',
      async (nivel) => {
        await publicado(tokenAdmin, { nivel });

        expect(await caixaDe(tokenAluno)).toEqual([]);
      },
    );

    it('publicação barrada por conflito não deixa notificação para trás', async () => {
      await publicado(tokenAdmin, { titulo: 'E2E Reunião' });
      const b = await criar(tokenAdmin2, {
        titulo: 'E2E Obrigatório em conflito',
        nivel: NivelObrig.OBRIGATORIO,
      });

      await publicar(tokenAdmin2, b).expect(409);

      expect(await caixaDe(tokenAluno)).toEqual([]);
    });
  });

  describe('DISPENSA_REGISTRADA', () => {
    it('avisa o autor, com o nome do aluno e o link dos participantes', async () => {
      const id = await publicado(tokenAdmin, {
        titulo: 'E2E Simulado',
        nivel: NivelObrig.OBRIGATORIO,
      });

      await como(tokenAluno, 'post', `${COMUNICADOS}/${id}/dispensa`)
        .send({ justificativa: JUSTIFICATIVA })
        .expect(200);

      expect(await caixaDe(tokenAdmin)).toEqual([
        expect.objectContaining({
          tipo: 'DISPENSA_REGISTRADA',
          mensagem: 'Usuário ALUNO justificou a ausência em "E2E Simulado".',
          linkRelativo: `/comunicados/${id}/participantes`,
        }),
      ]);
      // A justificativa não viaja na notificação.
      expect(JSON.stringify(await caixaDe(tokenAdmin))).not.toContain(JUSTIFICATIVA);
    });

    it('trocar a justificativa avisa de novo', async () => {
      const id = await publicado(tokenAdmin, { nivel: NivelObrig.OBRIGATORIO });

      await como(tokenAluno, 'post', `${COMUNICADOS}/${id}/dispensa`)
        .send({ justificativa: JUSTIFICATIVA })
        .expect(200);
      await como(tokenAluno, 'post', `${COMUNICADOS}/${id}/dispensa`)
        .send({ justificativa: 'Viagem com a família.' })
        .expect(200);

      expect(await caixaDe(tokenAdmin)).toHaveLength(2);
    });

    it('dispensa recusada não avisa', async () => {
      const id = await publicado(tokenAdmin, { nivel: NivelObrig.OBRIGATORIO });

      await como(tokenAluno, 'post', `${COMUNICADOS}/${id}/dispensa`)
        .send({ justificativa: 'curta' })
        .expect(422);

      expect(await caixaDe(tokenAdmin)).toEqual([]);
    });
  });

  describe('CONFLITO_DETECTADO e POST /conflitos/:id/ciente', () => {
    it('avisa o autor do comunicado que já estava publicado, e não quem publicou por cima', async () => {
      const { conflitoId } = await parEmConflito();

      expect(await caixaDe(tokenAdmin)).toEqual([
        expect.objectContaining({
          tipo: 'CONFLITO_DETECTADO',
          mensagem: '"E2E Palestra" foi publicado no mesmo horário de "E2E Reunião".',
          linkRelativo: `/conflitos?conflito=${conflitoId}`,
        }),
      ]);
      expect(await caixaDe(tokenAdmin2)).toEqual([]);
    });

    it('quem publica por cima do próprio comunicado não é avisado', async () => {
      const a = await publicado(tokenAdmin, { titulo: 'E2E Meu A' });
      const b = await criar(tokenAdmin, { titulo: 'E2E Meu B' });

      await publicar(tokenAdmin, b, [a]).expect(200);

      expect(await caixaDe(tokenAdmin)).toEqual([]);
    });

    it('ciente marca a notificação como lida e o conflito segue PENDENTE (§5.7)', async () => {
      const { conflitoId } = await parEmConflito();
      expect(await naoLidasDe(tokenAdmin)).toBe(1);

      await como(tokenAdmin, 'post', `${CONFLITOS}/${conflitoId}/ciente`).expect(204);

      expect(await naoLidasDe(tokenAdmin)).toBe(0);
      const [notificacao] = await caixaDe(tokenAdmin);
      expect(notificacao.lidaEm).not.toBeNull();

      const conflito = await amb.prisma.conflito.findUniqueOrThrow({
        where: { id: conflitoId },
      });
      expect(conflito.status).toBe(StatusConflito.PENDENTE);
    });

    it('ciente não mexe nas outras notificações do usuário', async () => {
      const { conflitoId } = await parEmConflito();
      const obrigatorio = await publicado(tokenAdmin, {
        titulo: 'E2E Outro',
        nivel: NivelObrig.OBRIGATORIO,
        ...evento(10, 12),
      });
      await como(tokenAluno, 'post', `${COMUNICADOS}/${obrigatorio}/dispensa`)
        .send({ justificativa: JUSTIFICATIVA })
        .expect(200);
      expect(await naoLidasDe(tokenAdmin)).toBe(2);

      await como(tokenAdmin, 'post', `${CONFLITOS}/${conflitoId}/ciente`).expect(204);

      expect(await naoLidasDe(tokenAdmin)).toBe(1);
    });

    it('é idempotente, e o outro autor também pode marcar', async () => {
      const { conflitoId } = await parEmConflito();

      await como(tokenAdmin, 'post', `${CONFLITOS}/${conflitoId}/ciente`).expect(204);
      await como(tokenAdmin, 'post', `${CONFLITOS}/${conflitoId}/ciente`).expect(204);
      await como(tokenAdmin2, 'post', `${CONFLITOS}/${conflitoId}/ciente`).expect(204);
    });

    it('só os envolvidos: gestor de fora e Super Admin recebem SEM_PERMISSAO', async () => {
      const { conflitoId } = await parEmConflito();

      for (const token of [tokenGremio, tokenSa]) {
        const { body } = await como(
          token,
          'post',
          `${CONFLITOS}/${conflitoId}/ciente`,
        ).expect(403);

        expect(body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
      }
      expect(await naoLidasDe(tokenAdmin)).toBe(1);
    });

    it('conflito inexistente é CONFLITO_NAO_ENCONTRADO; aluno, 403', async () => {
      const { body } = await como(
        tokenAdmin,
        'post',
        `${CONFLITOS}/${ID_INEXISTENTE}/ciente`,
      ).expect(404);

      expect(body).toMatchObject({ codigo: 'CONFLITO_NAO_ENCONTRADO' });
      await como(tokenAluno, 'post', `${CONFLITOS}/${ID_INEXISTENTE}/ciente`).expect(403);
    });
  });

  describe('CONFLITO_RESOLVIDO', () => {
    it('avisa os dois autores quando a sobreposição deixa de existir', async () => {
      const { b, conflitoId } = await parEmConflito();

      await como(tokenAdmin2, 'patch', `${COMUNICADOS}/${b}`)
        .send(evento(10, 12))
        .expect(200);

      const resolvido = expect.objectContaining({
        tipo: 'CONFLITO_RESOLVIDO',
        mensagem: '"E2E Reunião" e "E2E Palestra" não disputam mais o mesmo horário.',
        linkRelativo: `/conflitos?conflito=${conflitoId}`,
      }) as unknown;

      expect(await caixaDe(tokenAdmin)).toContainEqual(resolvido);
      expect(await caixaDe(tokenAdmin2)).toEqual([resolvido]);
    });

    it('edição que mantém o conflito não avisa ninguém', async () => {
      const { b } = await parEmConflito();

      await como(tokenAdmin2, 'patch', `${COMUNICADOS}/${b}`)
        .send({ titulo: 'E2E Palestra corrigida' })
        .expect(200);

      expect(await caixaDe(tokenAdmin2)).toEqual([]);
      // O autor de A segue só com o aviso original.
      expect(await caixaDe(tokenAdmin)).toHaveLength(1);
    });
  });

  describe('AUTORIZACAO_SOLICITADA, _APROVADA e _RECUSADA', () => {
    async function solicitar(
      comunicadoId: string,
      token: string,
    ): Promise<string> {
      const { body } = await como(
        token,
        'post',
        `${COMUNICADOS}/${comunicadoId}/autorizacao`,
      ).expect(201);

      return (body as { id: string }).id;
    }

    it('solicitar avisa o Super Admin, com o link da solicitação', async () => {
      const comunicadoId = await criar(tokenGremio, { titulo: 'E2E Festa' });

      const solicitacaoId = await solicitar(comunicadoId, tokenGremio);

      expect(await caixaDe(tokenSa)).toEqual([
        expect.objectContaining({
          tipo: 'AUTORIZACAO_SOLICITADA',
          mensagem: 'Usuário GREMIO pediu autorização para publicar "E2E Festa".',
          linkRelativo: `/autorizacoes/${solicitacaoId}`,
        }),
      ]);
      expect(await caixaDe(tokenGremio)).toEqual([]);
    });

    it('a decisão avisa quem solicitou e o autor, quando são pessoas diferentes', async () => {
      const comunicadoId = await criar(tokenGremio, { titulo: 'E2E Festa' });
      const solicitacaoId = await solicitar(comunicadoId, tokenGremio2);

      await como(tokenSa, 'post', `${AUTORIZACOES}/${solicitacaoId}/aprovar`)
        .send({})
        .expect(200);

      const aprovada = [
        expect.objectContaining({
          tipo: 'AUTORIZACAO_APROVADA',
          titulo: 'Autorização aprovada',
          mensagem: '"E2E Festa" foi autorizado. Agora é só publicar.',
          linkRelativo: `/comunicados/${comunicadoId}`,
        }),
      ];
      expect(await caixaDe(tokenGremio)).toEqual(aprovada);
      expect(await caixaDe(tokenGremio2)).toEqual(aprovada);
    });

    it('quando quem solicitou é o autor, chega uma notificação só', async () => {
      const comunicadoId = await criar(tokenGremio, { titulo: 'E2E Festa' });
      const solicitacaoId = await solicitar(comunicadoId, tokenGremio);

      await como(tokenSa, 'post', `${AUTORIZACOES}/${solicitacaoId}/recusar`)
        .send({ parecer: 'Falta o local.' })
        .expect(200);

      expect(await caixaDe(tokenGremio)).toEqual([
        expect.objectContaining({
          tipo: 'AUTORIZACAO_RECUSADA',
          mensagem:
            '"E2E Festa" não foi autorizado. Veja o parecer, edite e reenvie.',
          linkRelativo: `/comunicados/${comunicadoId}`,
        }),
      ]);
    });

    it('cancelar a solicitação não avisa ninguém', async () => {
      const comunicadoId = await criar(tokenGremio, { titulo: 'E2E Festa' });
      await solicitar(comunicadoId, tokenGremio);
      const antes = (await caixaDe(tokenSa)).length;

      await como(tokenGremio, 'delete', `${COMUNICADOS}/${comunicadoId}/autorizacao`).expect(204);

      expect(await caixaDe(tokenSa)).toHaveLength(antes);
      expect(await caixaDe(tokenGremio)).toEqual([]);
    });
  });

  describe('rotas de /notificacoes (§5.10)', () => {
    /** Deixa o aluno com três notificações, da mais antiga para a mais nova. */
    async function tresNotificacoes(): Promise<void> {
      for (const horas of [2, 6, 10]) {
        await publicado(tokenAdmin, {
          titulo: `E2E Obrigatório das ${String(horas)}h`,
          nivel: NivelObrig.OBRIGATORIO,
          ...evento(horas, horas + 1),
        });
      }
    }

    it('lista no envelope paginado, da mais nova para a mais antiga', async () => {
      await tresNotificacoes();

      const { body } = await como(tokenAluno, 'get', `${NOTIFICACOES}?limite=2`).expect(200);
      const resposta = body as { dados: NotificacaoDaApi[]; meta: unknown };

      expect(resposta.meta).toEqual({ page: 1, limite: 2, total: 3, totalPaginas: 2 });
      expect(resposta.dados.map((n) => n.mensagem)).toEqual([
        '"E2E Obrigatório das 10h" entrou na sua agenda.',
        '"E2E Obrigatório das 6h" entrou na sua agenda.',
      ]);
      expect(Object.keys(resposta.dados[0]).sort()).toEqual([
        'criadoEm',
        'entidade',
        'entidadeId',
        'id',
        'lidaEm',
        'linkRelativo',
        'mensagem',
        'tipo',
        'titulo',
      ]);
    });

    it('PATCH /:id/lida marca uma, e apenasNaoLidas a deixa de fora', async () => {
      await tresNotificacoes();
      const [primeira] = await caixaDe(tokenAluno);

      const { body } = await como(
        tokenAluno,
        'patch',
        `${NOTIFICACOES}/${primeira.id}/lida`,
      ).expect(200);

      expect((body as NotificacaoDaApi).lidaEm).not.toBeNull();
      expect(await naoLidasDe(tokenAluno)).toBe(2);

      const naoLidas = await caixaDe(tokenAluno, '&apenasNaoLidas=true');
      expect(naoLidas).toHaveLength(2);
      expect(naoLidas.map((n) => n.id)).not.toContain(primeira.id);
      expect(await caixaDe(tokenAluno, '&apenasNaoLidas=false')).toHaveLength(3);
    });

    it('marcar de novo mantém a data da primeira leitura', async () => {
      await tresNotificacoes();
      const [primeira] = await caixaDe(tokenAluno);

      const uma = await como(tokenAluno, 'patch', `${NOTIFICACOES}/${primeira.id}/lida`).expect(200);
      const outra = await como(tokenAluno, 'patch', `${NOTIFICACOES}/${primeira.id}/lida`).expect(200);

      expect((outra.body as NotificacaoDaApi).lidaEm).toBe(
        (uma.body as NotificacaoDaApi).lidaEm,
      );
    });

    it('notificação de outra pessoa responde como se não existisse', async () => {
      await tresNotificacoes();
      const [doAluno] = await caixaDe(tokenAluno);

      for (const id of [doAluno.id, ID_INEXISTENTE]) {
        const { body } = await como(
          tokenAdmin,
          'patch',
          `${NOTIFICACOES}/${id}/lida`,
        ).expect(404);

        expect(body).toMatchObject({ codigo: 'NOTIFICACAO_NAO_ENCONTRADA' });
      }
      expect(await naoLidasDe(tokenAluno)).toBe(3);
    });

    it('marcar-todas-lidas zera a contagem e diz quantas eram', async () => {
      await tresNotificacoes();

      const primeira = await como(
        tokenAluno,
        'post',
        `${NOTIFICACOES}/marcar-todas-lidas`,
      ).expect(200);
      const segunda = await como(
        tokenAluno,
        'post',
        `${NOTIFICACOES}/marcar-todas-lidas`,
      ).expect(200);

      expect(primeira.body).toEqual({ marcadas: 3 });
      expect(segunda.body).toEqual({ marcadas: 0 });
      expect(await naoLidasDe(tokenAluno)).toBe(0);
      expect(await caixaDe(tokenAluno)).toHaveLength(3);
    });

    it('cada usuário só enxerga e conta as próprias', async () => {
      await tresNotificacoes();

      expect(await caixaDe(tokenAlunoFora)).toEqual([]);
      expect(await naoLidasDe(tokenAlunoFora)).toBe(0);
      expect(await naoLidasDe(tokenAdmin)).toBe(0);
    });

    it('exige login e valida os parâmetros', async () => {
      await request(amb.servidor).get(NOTIFICACOES).expect(401);
      await request(amb.servidor).get(`${NOTIFICACOES}/contagem`).expect(401);
      await como(tokenAluno, 'get', `${NOTIFICACOES}?apenasNaoLidas=talvez`).expect(400);
      await como(tokenAluno, 'patch', `${NOTIFICACOES}/abc/lida`).expect(400);
    });
  });
});
