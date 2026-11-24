import { NivelObrig, Papel, Serie, Turno } from '@prisma/client';
import request from 'supertest';

import {
  Ambiente,
  autenticar,
  criarUsuario,
  limparDadosDeTeste,
  subirAplicacao,
} from './ambiente';

const COMUNICADOS = '/api/v1/comunicados';
const USUARIOS = '/api/v1/usuarios';
const AUDITORIA = '/api/v1/auditoria';
const CONFLITOS = '/api/v1/conflitos';
const AUTORIZACOES = '/api/v1/autorizacoes';
const ANO = 2026;
const HORA = 3_600_000;

const EMAIL_SA = 'e2e.aud.sa@pidge.test';
const EMAIL_ADMIN = 'e2e.aud.admin@pidge.test';
const EMAIL_ADMIN2 = 'e2e.aud.admin2@pidge.test';
const EMAIL_GREMIO = 'e2e.aud.gremio@pidge.test';
const EMAIL_ALUNO = 'e2e.aud.aluno@pidge.test';

const JUSTIFICATIVA = 'Consulta médica marcada.';

const BASE = Date.now();
const daquiA = (horas: number): string => new Date(BASE + horas * HORA).toISOString();
const evento = (inicio: number, fim: number) => ({
  inicioEvento: daquiA(inicio),
  fimEvento: daquiA(fim),
});

interface LogDaApi {
  id: string;
  acao: string;
  entidade: string;
  entidadeId: string;
  payloadAntes: Record<string, unknown> | null;
  payloadDepois: Record<string, unknown> | null;
  ip: string | null;
  criadoEm: string;
  ator: { id: string; nome: string; papel: Papel } | null;
}

describe('Auditoria (e2e)', () => {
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
  let gremioId: string;
  let alunoId: string;

  beforeAll(async () => {
    amb = await subirAplicacao();
    await limparDadosDeTeste(amb.prisma);

    const curso = await amb.prisma.curso.create({
      data: { nome: 'E2E Curso Auditoria', sigla: 'ZZD' },
    });
    cursoId = curso.id;

    saId = await criarUsuario(amb.prisma, EMAIL_SA, Papel.SUPER_ADMIN);
    adminId = await criarUsuario(amb.prisma, EMAIL_ADMIN, Papel.ADMIN);
    admin2Id = await criarUsuario(amb.prisma, EMAIL_ADMIN2, Papel.ADMIN);
    gremioId = await criarUsuario(amb.prisma, EMAIL_GREMIO, Papel.GREMIO);

    alunoId = await criarUsuario(amb.prisma, EMAIL_ALUNO, Papel.ALUNO, 'ZZD9001');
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
    tokenAdmin2 = await autenticar(amb.servidor, EMAIL_ADMIN2);
    tokenGremio = await autenticar(amb.servidor, EMAIL_GREMIO);
    tokenAluno = await autenticar(amb.servidor, EMAIL_ALUNO);
  });

  afterAll(async () => {
    await limparDadosDeTeste(amb.prisma);
    await amb.app.close();
  });

  afterEach(async () => {
    await amb.prisma.comunicado.deleteMany({
      where: { titulo: { startsWith: 'E2E ' } },
    });
    // Cada teste lê só os logs que ele mesmo causou.
    await amb.prisma.logAuditoria.deleteMany({
      where: { ator: { email: { contains: '@pidge.test' } } },
    });
  });

  const como = (
    token: string,
    metodo: 'get' | 'post' | 'patch' | 'delete',
    caminho: string,
  ) => request(amb.servidor)[metodo](caminho).set('Authorization', `Bearer ${token}`);

  /** Os logs de um ator, do mais antigo para o mais novo. */
  async function logsDe(atorId: string, consulta = ''): Promise<LogDaApi[]> {
    const { body } = await como(
      tokenSa,
      'get',
      `${AUDITORIA}?limite=100&ordem=asc&atorId=${atorId}${consulta}`,
    ).expect(200);

    return (body as { dados: LogDaApi[] }).dados;
  }

  const acoesDe = async (atorId: string): Promise<string[]> =>
    (await logsDe(atorId)).map((log) => log.acao);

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

  describe('GET /auditoria', () => {
    it('só o Super Admin lê (§7)', async () => {
      for (const token of [tokenAdmin, tokenGremio, tokenAluno]) {
        const { body } = await como(token, 'get', AUDITORIA).expect(403);
        expect(body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
      }
      await request(amb.servidor).get(AUDITORIA).expect(401);
    });

    it('devolve o envelope paginado, com quem fez, o quê, em quê e de onde', async () => {
      const id = await publicado(tokenAdmin);

      const { body } = await como(
        tokenSa,
        'get',
        `${AUDITORIA}?atorId=${adminId}`,
      ).expect(200);
      const resposta = body as { dados: LogDaApi[]; meta: unknown };

      expect(resposta.meta).toEqual({ page: 1, limite: 20, total: 1, totalPaginas: 1 });
      expect(resposta.dados[0]).toMatchObject({
        acao: 'COMUNICADO_PUBLICADO',
        entidade: 'Comunicado',
        entidadeId: id,
        ator: { id: adminId, nome: 'Usuário ADMIN', papel: Papel.ADMIN },
      });
      // O IP vem do contexto da requisição, sem passar por parâmetro.
      expect(resposta.dados[0].ip).toEqual(expect.any(String));
      expect(resposta.dados[0].ip).not.toBe('');
    });

    it('filtra por ação, entidade, ator e período', async () => {
      const id = await publicado(tokenAdmin);
      await como(tokenAdmin, 'post', `${COMUNICADOS}/${id}/arquivar`).expect(200);
      await publicado(tokenAdmin2, { ...evento(10, 12) });

      const amanha = encodeURIComponent(new Date(Date.now() + 24 * HORA).toISOString());
      const ontem = encodeURIComponent(new Date(Date.now() - 24 * HORA).toISOString());

      expect(await acoesDe(adminId)).toEqual([
        'COMUNICADO_PUBLICADO',
        'COMUNICADO_ARQUIVADO',
      ]);
      expect(
        (await logsDe(adminId, '&acao=COMUNICADO_ARQUIVADO')).map((l) => l.acao),
      ).toEqual(['COMUNICADO_ARQUIVADO']);
      expect(await logsDe(adminId, '&entidade=Comunicado')).toHaveLength(2);
      expect(await logsDe(adminId, '&entidade=Usuario')).toEqual([]);
      expect(await logsDe(admin2Id)).toHaveLength(1);
      expect(await logsDe(adminId, `&de=${amanha}`)).toEqual([]);
      expect(await logsDe(adminId, `&de=${ontem}&ate=${amanha}`)).toHaveLength(2);
    });

    it('recusa ação e entidade que não existem no catálogo', async () => {
      await como(tokenSa, 'get', `${AUDITORIA}?acao=INVENTADA`).expect(400);
      await como(tokenSa, 'get', `${AUDITORIA}?entidade=Inventada`).expect(400);
      await como(tokenSa, 'get', `${AUDITORIA}?atorId=abc`).expect(400);
    });
  });

  describe('contas (§5.2)', () => {
    it('criar, editar, trocar credenciais, resetar senha, desativar e excluir', async () => {
      const criado = await como(tokenSa, 'post', USUARIOS)
        .send({
          nome: 'E2E Gestora Auditada',
          email: 'e2e.aud.nova@pidge.test',
          papel: Papel.ADMIN,
        })
        .expect(201);
      const id = (criado.body as { usuario: { id: string } }).usuario.id;
      const senha = (criado.body as { senhaProvisoria: string }).senhaProvisoria;

      await como(tokenSa, 'patch', `${USUARIOS}/${id}`)
        .send({ nome: 'E2E Gestora Renomeada' })
        .expect(200);
      await como(tokenSa, 'patch', `${USUARIOS}/${id}/credenciais`)
        .send({ email: 'e2e.aud.outra@pidge.test' })
        .expect(200);
      const reset = await como(tokenSa, 'post', `${USUARIOS}/${id}/resetar-senha`).expect(200);
      await como(tokenSa, 'patch', `${USUARIOS}/${id}/status`)
        .send({ ativo: false })
        .expect(200);
      await como(tokenSa, 'delete', `${USUARIOS}/${id}`).expect(204);

      const logs = (await logsDe(saId)).filter((log) => log.entidadeId === id);

      expect(logs.map((log) => log.acao)).toEqual([
        'USUARIO_CRIADO',
        'USUARIO_ATUALIZADO',
        'USUARIO_CREDENCIAIS_ALTERADAS',
        'USUARIO_SENHA_RESETADA',
        'USUARIO_STATUS_ALTERADO',
        'USUARIO_EXCLUIDO',
      ]);

      const [criacao, edicao, credenciais, resetada, status, exclusao] = logs;

      expect(criacao.payloadDepois).toEqual({
        nome: 'E2E Gestora Auditada',
        email: 'e2e.aud.nova@pidge.test',
        matricula: null,
        papel: Papel.ADMIN,
      });
      expect(edicao.payloadAntes).toMatchObject({ nome: 'E2E Gestora Auditada' });
      expect(edicao.payloadDepois).toMatchObject({ nome: 'E2E Gestora Renomeada' });
      // Desde 24/11/2026 a rota troca também a matrícula, e o log guarda as duas.
      expect(credenciais.payloadAntes).toEqual({
        email: 'e2e.aud.nova@pidge.test',
        matricula: null,
      });
      expect(credenciais.payloadDepois).toEqual({
        email: 'e2e.aud.outra@pidge.test',
        matricula: null,
      });
      expect(resetada.payloadAntes).toBeNull();
      expect(resetada.payloadDepois).toBeNull();
      expect(status.payloadAntes).toEqual({ ativo: true });
      expect(status.payloadDepois).toEqual({ ativo: false });
      // O e-mail real sobrevive no log; na conta, ele foi anonimizado.
      expect(exclusao.payloadAntes).toMatchObject({
        nome: 'E2E Gestora Renomeada',
        email: 'e2e.aud.outra@pidge.test',
      });

      // Nenhuma senha, em nenhum formato, em nenhum log.
      const tudo = JSON.stringify(logs);
      expect(tudo).not.toContain(senha);
      expect(tudo).not.toContain((reset.body as { senhaProvisoria: string }).senhaProvisoria);
      expect(tudo).not.toContain('$argon2');
      expect(tudo).not.toContain('senha');
    });

    it('a importação gera um log só, com os totais', async () => {
      const csv =
        'nome,email,papel,matricula,curso,serie,turno,anoLetivo\n' +
        'E2E Importada Um,e2e.aud.imp1@pidge.test,ADMIN,,,,,\n' +
        'E2E Importada Dois,e2e.aud.imp2@pidge.test,GREMIO,,,,,\n';

      const { body } = await como(tokenSa, 'post', `${USUARIOS}/importar`)
        .attach('arquivo', Buffer.from(csv), 'contas.csv')
        .expect(201);
      expect((body as { criados: number }).criados).toBe(2);

      const importacoes = await logsDe(saId, '&acao=USUARIOS_IMPORTADOS');

      expect(importacoes).toHaveLength(1);
      expect(importacoes[0]).toMatchObject({
        entidade: 'ImportacaoDeUsuarios',
        payloadDepois: {
          arquivo: 'contas.csv',
          linhas: 2,
          criados: 2,
          matriculados: 0,
          ignorados: 0,
          erros: 0,
        },
      });
    });

    it('escrita que falha não deixa log', async () => {
      await como(tokenSa, 'post', USUARIOS)
        .send({ nome: 'E2E Repetida', email: EMAIL_ADMIN, papel: Papel.ADMIN })
        .expect(409);

      expect(await logsDe(saId)).toEqual([]);
    });
  });

  describe('comunicados (§5.4 e §6.2)', () => {
    it('publicar, despublicar, arquivar e excluir', async () => {
      const id = await publicado(tokenAdmin, { titulo: 'E2E Auditado' });
      await como(tokenAdmin, 'post', `${COMUNICADOS}/${id}/despublicar`).expect(200);
      await publicar(tokenAdmin, id).expect(200);
      await como(tokenAdmin, 'post', `${COMUNICADOS}/${id}/arquivar`).expect(200);
      await como(tokenAdmin, 'delete', `${COMUNICADOS}/${id}`).expect(204);

      const logs = await logsDe(adminId);

      expect(logs.map((log) => log.acao)).toEqual([
        'COMUNICADO_PUBLICADO',
        'COMUNICADO_DESPUBLICADO',
        'COMUNICADO_PUBLICADO',
        'COMUNICADO_ARQUIVADO',
        'COMUNICADO_EXCLUIDO',
      ]);
      expect(logs.every((log) => log.entidadeId === id)).toBe(true);
      expect(logs[0].payloadAntes).toEqual({ status: 'RASCUNHO' });
      expect(logs[0].payloadDepois).toEqual({
        status: 'PUBLICADO',
        nivel: 'OPCIONAL',
        alcance: 1,
        conflitosConfirmados: [],
      });
      expect(logs[1].payloadDepois).toEqual({ status: 'RASCUNHO' });
      expect(logs[3].payloadAntes).toEqual({ status: 'PUBLICADO' });
      expect(logs[4].payloadAntes).toEqual({
        status: 'ARQUIVADO',
        titulo: 'E2E Auditado',
      });
    });

    it('criar e editar rascunho não entram no log', async () => {
      const id = await criar(tokenAdmin);
      await como(tokenAdmin, 'patch', `${COMUNICADOS}/${id}`)
        .send({ titulo: 'E2E Editado' })
        .expect(200);

      expect(await logsDe(adminId)).toEqual([]);
    });

    it('publicação forçada registra o conflito e quem o confirmou', async () => {
      const a = await publicado(tokenAdmin, { titulo: 'E2E A' });
      const b = await criar(tokenAdmin2, { titulo: 'E2E B' });

      // O 409 não publica, então não deixa log.
      await publicar(tokenAdmin2, b).expect(409);
      expect(await logsDe(admin2Id)).toEqual([]);

      await publicar(tokenAdmin2, b, [a]).expect(200);

      const conflito = await amb.prisma.conflito.findFirstOrThrow({
        where: { comunicadoAId: a, comunicadoBId: b },
      });
      const logs = await logsDe(admin2Id);

      expect(logs.map((log) => log.acao).sort()).toEqual([
        'COMUNICADO_PUBLICADO',
        'CONFLITO_REGISTRADO',
      ]);

      const registrado = logs.find((log) => log.acao === 'CONFLITO_REGISTRADO');
      expect(registrado).toMatchObject({
        entidade: 'Conflito',
        entidadeId: conflito.id,
        payloadDepois: {
          comunicadoAId: a,
          comunicadoBId: b,
          alunosAfetados: 1,
          minutosSobrepostos: 120,
        },
      });

      const publicacao = logs.find((log) => log.acao === 'COMUNICADO_PUBLICADO');
      expect(publicacao?.payloadDepois).toMatchObject({ conflitosConfirmados: [a] });

      await como(tokenSa, 'post', `${CONFLITOS}/${conflito.id}/autorizar-convivencia`)
        .send({ observacao: 'Públicos se dividem.' })
        .expect(200);

      expect(await logsDe(saId)).toEqual([
        expect.objectContaining({
          acao: 'CONFLITO_CONVIVENCIA_AUTORIZADA',
          entidadeId: conflito.id,
          payloadAntes: { status: 'PENDENTE' },
          payloadDepois: {
            status: 'CONVIVENCIA_AUTORIZADA',
            observacao: 'Públicos se dividem.',
          },
        }),
      ]);
    });
  });

  describe('dispensas (§6.4)', () => {
    it('registrar e cancelar, sem a justificativa no log', async () => {
      const id = await publicado(tokenAdmin, { nivel: NivelObrig.OBRIGATORIO });

      await como(tokenAluno, 'post', `${COMUNICADOS}/${id}/dispensa`)
        .send({ justificativa: JUSTIFICATIVA })
        .expect(200);
      await como(tokenAluno, 'delete', `${COMUNICADOS}/${id}/dispensa`).expect(204);
      // Cancelar de novo não tem o que registrar.
      await como(tokenAluno, 'delete', `${COMUNICADOS}/${id}/dispensa`).expect(204);

      const logs = await logsDe(alunoId);

      expect(logs.map((log) => log.acao)).toEqual([
        'DISPENSA_REGISTRADA',
        'DISPENSA_CANCELADA',
      ]);
      expect(logs[0]).toMatchObject({
        entidade: 'ItemAgenda',
        ator: { id: alunoId, papel: Papel.ALUNO },
        payloadAntes: { status: 'CONFIRMADO' },
        payloadDepois: { status: 'DISPENSADO', comunicadoId: id },
      });
      expect(logs[1].payloadDepois).toEqual({ status: 'CONFIRMADO', comunicadoId: id });
      expect(JSON.stringify(logs)).not.toContain(JUSTIFICATIVA);
    });

    it('marcar na agenda e registrar leitura não entram no log', async () => {
      const id = await publicado(tokenAdmin);

      await como(tokenAluno, 'post', `${COMUNICADOS}/${id}/agenda`).expect(200);
      await como(tokenAluno, 'post', `${COMUNICADOS}/${id}/leitura`).expect(200);
      await como(tokenAluno, 'delete', `${COMUNICADOS}/${id}/agenda`).expect(204);

      expect(await logsDe(alunoId)).toEqual([]);
    });
  });

  describe('autorizações do grêmio (§5.6)', () => {
    it('solicitar, cancelar, aprovar e recusar', async () => {
      const comunicadoId = await criar(tokenGremio, { titulo: 'E2E Festa' });
      const rota = `${COMUNICADOS}/${comunicadoId}/autorizacao`;

      const primeira = await como(tokenGremio, 'post', rota).expect(201);
      await como(tokenGremio, 'delete', rota).expect(204);

      const segunda = await como(tokenGremio, 'post', rota).expect(201);
      const segundaId = (segunda.body as { id: string }).id;
      await como(tokenSa, 'post', `${AUTORIZACOES}/${segundaId}/recusar`)
        .send({ parecer: 'Falta o local.' })
        .expect(200);

      await como(tokenGremio, 'patch', `${COMUNICADOS}/${comunicadoId}`)
        .send({ local: 'Quadra' })
        .expect(200);
      const terceira = await como(tokenGremio, 'post', rota).expect(201);
      const terceiraId = (terceira.body as { id: string }).id;
      await como(tokenSa, 'post', `${AUTORIZACOES}/${terceiraId}/aprovar`)
        .send({ observacao: 'Agora sim.' })
        .expect(200);

      expect(await acoesDe(gremioId)).toEqual([
        'AUTORIZACAO_SOLICITADA',
        'AUTORIZACAO_CANCELADA',
        'AUTORIZACAO_SOLICITADA',
        'AUTORIZACAO_SOLICITADA',
      ]);

      const doSa = await logsDe(saId);
      expect(doSa.map((log) => log.acao)).toEqual([
        'AUTORIZACAO_RECUSADA',
        'AUTORIZACAO_APROVADA',
      ]);
      expect(doSa[0]).toMatchObject({
        entidade: 'SolicitacaoAutorizacao',
        entidadeId: segundaId,
        payloadAntes: { status: 'PENDENTE' },
        payloadDepois: {
          status: 'RECUSADA',
          comunicadoId,
          parecer: 'Falta o local.',
        },
      });
      expect(doSa[1].payloadDepois).toEqual({
        status: 'APROVADA',
        comunicadoId,
        parecer: 'Agora sim.',
      });

      const [cancelada] = await logsDe(gremioId, '&acao=AUTORIZACAO_CANCELADA');
      expect(cancelada.entidadeId).toBe((primeira.body as { id: string }).id);
    });
  });
});
