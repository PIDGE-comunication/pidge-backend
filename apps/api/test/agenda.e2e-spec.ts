import { NivelObrig, Papel, Serie, Turno } from '@prisma/client';
import request from 'supertest';

import {
  Ambiente,
  autenticar,
  criarUsuario,
  limparDadosDeTeste,
  subirAplicacao,
} from './ambiente';

const AGENDA = '/api/v1/agenda';
const COMUNICADOS = '/api/v1/comunicados';
const ANO = 2026;
const HORA = 3_600_000;

const EMAIL_ADMIN = 'e2e.age.admin@pidge.test';
const EMAIL_ALUNO = 'e2e.age.aluno@pidge.test';
const EMAIL_ALUNO_FORA = 'e2e.age.aluno.fora@pidge.test';

const ID_INEXISTENTE = '00000000-0000-4000-8000-000000000000';
const JUSTIFICATIVA = 'Consulta médica marcada.';

/** Janela de exibição que contém o agora e cabe os eventos dos testes. */
const EM_EXIBICAO = {
  inicioExibicao: new Date(Date.now() - 24 * HORA).toISOString(),
  fimExibicao: new Date(Date.now() + 24 * HORA).toISOString(),
};

/** Evento de uma hora, começando daqui a `emHoras` (negativo = já passou). */
function evento(emHoras: number): { inicioEvento: string; fimEvento: string } {
  return {
    inicioEvento: new Date(Date.now() + emHoras * HORA).toISOString(),
    fimEvento: new Date(Date.now() + (emHoras + 1) * HORA).toISOString(),
  };
}

interface ItemDaResposta {
  id: string;
  status: string;
  automatico: boolean;
  marcadoEm: string | null;
  justificativa: string | null;
  dispensadoEm: string | null;
  lidoEm: string | null;
  comunicado: { id: string; titulo: string; nivel: string };
}

describe('Agenda do aluno (e2e)', () => {
  let amb: Ambiente;
  let tokenAdmin: string;
  let tokenAluno: string;
  let tokenAlunoFora: string;
  let cursoId: string;
  let alunoId: string;

  beforeAll(async () => {
    amb = await subirAplicacao();
    await limparDadosDeTeste(amb.prisma);

    const curso = await amb.prisma.curso.create({
      data: { nome: 'E2E Curso Agenda', sigla: 'ZZA' },
    });
    cursoId = curso.id;

    await criarUsuario(amb.prisma, EMAIL_ADMIN, Papel.ADMIN);

    // Alvo: 3º ano tarde. Fora: 1º ano manhã. Mesmo curso.
    alunoId = await matricular(EMAIL_ALUNO, 'ZZA9001', Serie.TERCEIRO, Turno.TARDE);
    await matricular(EMAIL_ALUNO_FORA, 'ZZA9002', Serie.PRIMEIRO, Turno.MANHA);

    tokenAdmin = await autenticar(amb.servidor, EMAIL_ADMIN);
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
  });

  async function matricular(
    email: string,
    matricula: string,
    serie: Serie,
    turno: Turno,
  ): Promise<string> {
    const id = await criarUsuario(amb.prisma, email, Papel.ALUNO, matricula);
    await amb.prisma.perfilAluno.create({
      data: { usuarioId: id, anoLetivo: ANO, cursoId, serie, turno },
    });
    return id;
  }

  /** Cria e publica um comunicado para o 3º ano tarde; devolve o id. */
  async function publicar(extra: Record<string, unknown> = {}): Promise<string> {
    const criado = await request(amb.servidor)
      .post(COMUNICADOS)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        titulo: 'E2E Agenda',
        corpo: '## Conteúdo',
        nivel: NivelObrig.OPCIONAL,
        ...EM_EXIBICAO,
        ...evento(2),
        segmentos: [{ cursoId, serie: Serie.TERCEIRO, turno: Turno.TARDE }],
        ...extra,
      })
      .expect(201);

    const id = (criado.body as { id: string }).id;

    const publicarCom = (confirmarConflitos: string[]) =>
      request(amb.servidor)
        .post(`${COMUNICADOS}/${id}/publicar`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ confirmarConflitos });

    // Vários testes publicam dois eventos no mesmo horário para o mesmo
    // público. Conflito não é o assunto aqui, então o helper faz o que o front
    // faria: confirma o que o 409 apontar e publica (§6.2).
    const primeira = await publicarCom([]);

    if (primeira.status === 409) {
      const { conflitos } = (
        primeira.body as { detalhes: { conflitos: { comunicadoId: string }[] } }
      ).detalhes;

      await publicarCom(conflitos.map((c) => c.comunicadoId)).expect(200);
    } else {
      expect(primeira.status).toBe(200);
    }

    return id;
  }

  const obrigatorio = (extra: Record<string, unknown> = {}) =>
    publicar({ nivel: NivelObrig.OBRIGATORIO, ...extra });

  const comoAluno = (
    metodo: 'get' | 'post' | 'delete',
    caminho: string,
    token = tokenAluno,
  ) => request(amb.servidor)[metodo](caminho).set('Authorization', `Bearer ${token}`);

  async function agenda(consulta = ''): Promise<ItemDaResposta[]> {
    const { body } = await comoAluno('get', `${AGENDA}${consulta}`).expect(200);
    return body as ItemDaResposta[];
  }

  const linha = (comunicadoId: string) =>
    amb.prisma.itemAgenda.findUnique({
      where: { alunoId_comunicadoId: { alunoId, comunicadoId } },
    });

  describe('acesso', () => {
    it('gestão não tem agenda: SEM_PERMISSAO em todas as rotas', async () => {
      const id = await publicar();
      const comoAdmin = (metodo: 'get' | 'post' | 'delete', caminho: string) =>
        comoAluno(metodo, caminho, tokenAdmin);

      const respostas = await Promise.all([
        comoAdmin('get', AGENDA),
        comoAdmin('get', `${AGENDA}/proximos`),
        comoAdmin('get', `${AGENDA}/exportar.ics`),
        comoAdmin('post', `${COMUNICADOS}/${id}/agenda`),
        comoAdmin('delete', `${COMUNICADOS}/${id}/agenda`),
        comoAdmin('post', `${COMUNICADOS}/${id}/dispensa`),
        comoAdmin('delete', `${COMUNICADOS}/${id}/dispensa`),
        comoAdmin('post', `${COMUNICADOS}/${id}/leitura`),
      ]);

      for (const resposta of respostas) {
        expect(resposta.status).toBe(403);
        expect(resposta.body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
      }
    });

    it('sem token é 401', async () => {
      await request(amb.servidor).get(AGENDA).expect(401);
    });

    it('comunicado inexistente é COMUNICADO_NAO_ENCONTRADO', async () => {
      const { body } = await comoAluno(
        'post',
        `${COMUNICADOS}/${ID_INEXISTENTE}/leitura`,
      ).expect(404);

      expect(body).toMatchObject({ codigo: 'COMUNICADO_NAO_ENCONTRADO' });
    });

    it('id que não é uuid é 400', async () => {
      await comoAluno('post', `${COMUNICADOS}/abc/agenda`).expect(400);
    });

    it('aluno de fora do público não marca, não dispensa e não lê', async () => {
      const opcional = await publicar();
      const obrigatorioId = await obrigatorio();

      const respostas = await Promise.all([
        comoAluno('post', `${COMUNICADOS}/${opcional}/agenda`, tokenAlunoFora),
        comoAluno('post', `${COMUNICADOS}/${opcional}/leitura`, tokenAlunoFora),
        comoAluno(
          'post',
          `${COMUNICADOS}/${obrigatorioId}/dispensa`,
          tokenAlunoFora,
        ).send({ justificativa: JUSTIFICATIVA }),
      ]);

      for (const resposta of respostas) {
        expect(resposta.status).toBe(403);
        expect(resposta.body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
      }
      expect(
        await amb.prisma.itemAgenda.count({
          where: { comunicadoId: { in: [opcional, obrigatorioId] }, alunoId: { not: alunoId } },
        }),
      ).toBe(0);
    });

    it('rascunho não aceita ação do aluno', async () => {
      const criado = await request(amb.servidor)
        .post(COMUNICADOS)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({
          titulo: 'E2E Agenda rascunho',
          corpo: '## Conteúdo',
          nivel: NivelObrig.OPCIONAL,
          ...EM_EXIBICAO,
          ...evento(2),
          segmentos: [{ cursoId, serie: Serie.TERCEIRO, turno: Turno.TARDE }],
        })
        .expect(201);

      const { body } = await comoAluno(
        'post',
        `${COMUNICADOS}/${(criado.body as { id: string }).id}/agenda`,
      ).expect(403);

      expect(body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
    });
  });

  describe('POST /comunicados/:id/leitura', () => {
    it('grava lidoEm em linha que não entra na agenda (§5.8.1)', async () => {
      const id = await publicar({
        nivel: NivelObrig.INFORMATIVO,
        inicioEvento: null,
        fimEvento: null,
      });

      const { body } = await comoAluno(
        'post',
        `${COMUNICADOS}/${id}/leitura`,
      ).expect(200);

      expect(body).toMatchObject({
        status: 'CONFIRMADO',
        automatico: false,
        marcadoEm: null,
        comunicado: { id, nivel: 'INFORMATIVO' },
      });
      expect((body as ItemDaResposta).lidoEm).not.toBeNull();
      expect(await agenda()).toHaveLength(0);
    });

    it('ler um OPCIONAL não o põe na agenda', async () => {
      const id = await publicar();

      await comoAluno('post', `${COMUNICADOS}/${id}/leitura`).expect(200);

      expect(await agenda()).toHaveLength(0);
    });

    it('ler de novo mantém a data da primeira leitura', async () => {
      const id = await publicar();

      const primeira = await comoAluno(
        'post',
        `${COMUNICADOS}/${id}/leitura`,
      ).expect(200);
      const segunda = await comoAluno(
        'post',
        `${COMUNICADOS}/${id}/leitura`,
      ).expect(200);

      expect((segunda.body as ItemDaResposta).lidoEm).toBe(
        (primeira.body as ItemDaResposta).lidoEm,
      );
    });

    it('em OBRIGATORIO grava no item do fan-out, sem criar outro', async () => {
      const id = await obrigatorio();

      const { body } = await comoAluno(
        'post',
        `${COMUNICADOS}/${id}/leitura`,
      ).expect(200);

      expect(body).toMatchObject({ automatico: true, status: 'CONFIRMADO' });
      expect((body as ItemDaResposta).lidoEm).not.toBeNull();
      expect(
        await amb.prisma.itemAgenda.count({ where: { comunicadoId: id } }),
      ).toBe(1);
    });
  });

  describe('POST e DELETE /comunicados/:id/agenda', () => {
    it('marca um OPCIONAL e ele aparece na agenda com o comunicado embutido', async () => {
      const id = await publicar({ local: 'Quadra' });

      const { body } = await comoAluno(
        'post',
        `${COMUNICADOS}/${id}/agenda`,
      ).expect(200);

      expect(body).toMatchObject({ status: 'CONFIRMADO', automatico: false });
      expect((body as ItemDaResposta).marcadoEm).not.toBeNull();

      const itens = await agenda();
      expect(itens).toHaveLength(1);
      expect(itens[0]).toMatchObject({
        id: (body as ItemDaResposta).id,
        comunicado: {
          id,
          titulo: 'E2E Agenda',
          nivel: 'OPCIONAL',
          local: 'Quadra',
        },
      });
    });

    it('marcar de novo é idempotente', async () => {
      const id = await publicar();

      const primeira = await comoAluno(
        'post',
        `${COMUNICADOS}/${id}/agenda`,
      ).expect(200);
      const segunda = await comoAluno(
        'post',
        `${COMUNICADOS}/${id}/agenda`,
      ).expect(200);

      expect(segunda.body).toEqual(primeira.body);
      expect(
        await amb.prisma.itemAgenda.count({ where: { comunicadoId: id } }),
      ).toBe(1);
    });

    it('desmarcar tira da agenda e preserva a linha e a leitura', async () => {
      const id = await publicar();
      await comoAluno('post', `${COMUNICADOS}/${id}/leitura`).expect(200);
      await comoAluno('post', `${COMUNICADOS}/${id}/agenda`).expect(200);

      await comoAluno('delete', `${COMUNICADOS}/${id}/agenda`).expect(204);

      expect(await agenda()).toHaveLength(0);
      const guardado = await linha(id);
      expect(guardado).toMatchObject({ marcadoEm: null, automatico: false });
      expect(guardado?.lidoEm).not.toBeNull();
    });

    it('desmarcar o que não estava marcado é 204 e não cria nada', async () => {
      const id = await publicar();

      await comoAluno('delete', `${COMUNICADOS}/${id}/agenda`).expect(204);

      expect(await linha(id)).toBeNull();
    });

    it.each([
      ['INFORMATIVO', { nivel: NivelObrig.INFORMATIVO }],
      ['OBRIGATORIO', { nivel: NivelObrig.OBRIGATORIO }],
      ['OPCIONAL sem evento', { inicioEvento: null, fimEvento: null }],
    ])('recusa marcar %s com NIVEL_INCOMPATIVEL', async (_caso, extra) => {
      const id = await publicar(extra);

      const { body } = await comoAluno(
        'post',
        `${COMUNICADOS}/${id}/agenda`,
      ).expect(422);

      expect(body).toMatchObject({ codigo: 'NIVEL_INCOMPATIVEL' });
    });

    it('DELETE em OBRIGATORIO é DISPENSA_NAO_PERMITIDA e o item fica (§6.4)', async () => {
      const id = await obrigatorio();

      const { body } = await comoAluno(
        'delete',
        `${COMUNICADOS}/${id}/agenda`,
      ).expect(422);

      expect(body).toMatchObject({ codigo: 'DISPENSA_NAO_PERMITIDA' });
      expect(await linha(id)).toMatchObject({
        status: 'CONFIRMADO',
        automatico: true,
      });
    });
  });

  describe('POST e DELETE /comunicados/:id/dispensa', () => {
    it.each([
      ['sem corpo', {}],
      ['vazia', { justificativa: '' }],
      ['com 9 caracteres', { justificativa: '123456789' }],
      ['só espaços', { justificativa: '             ' }],
    ])('justificativa %s é JUSTIFICATIVA_OBRIGATORIA', async (_caso, corpo) => {
      const id = await obrigatorio();

      const { body } = await comoAluno('post', `${COMUNICADOS}/${id}/dispensa`)
        .send(corpo)
        .expect(422);

      expect(body).toMatchObject({ codigo: 'JUSTIFICATIVA_OBRIGATORIA' });
      expect(await linha(id)).toMatchObject({ status: 'CONFIRMADO' });
    });

    it('dispensa muda o status sem tirar o item do banco (§2.3)', async () => {
      const id = await obrigatorio();

      const { body } = await comoAluno('post', `${COMUNICADOS}/${id}/dispensa`)
        .send({ justificativa: JUSTIFICATIVA })
        .expect(200);

      expect(body).toMatchObject({
        status: 'DISPENSADO',
        automatico: true,
        justificativa: JUSTIFICATIVA,
      });
      expect((body as ItemDaResposta).dispensadoEm).not.toBeNull();
    });

    it('dispensado some da agenda padrão e volta com incluirDispensados=true', async () => {
      const id = await obrigatorio();
      await comoAluno('post', `${COMUNICADOS}/${id}/dispensa`)
        .send({ justificativa: JUSTIFICATIVA })
        .expect(200);

      expect(await agenda()).toHaveLength(0);
      expect(await agenda('?incluirDispensados=false')).toHaveLength(0);

      const comDispensados = await agenda('?incluirDispensados=true');
      expect(comDispensados).toHaveLength(1);
      expect(comDispensados[0]).toMatchObject({
        status: 'DISPENSADO',
        justificativa: JUSTIFICATIVA,
      });
    });

    it('dispensar de novo troca a justificativa e mantém a data', async () => {
      const id = await obrigatorio();
      const primeira = await comoAluno('post', `${COMUNICADOS}/${id}/dispensa`)
        .send({ justificativa: JUSTIFICATIVA })
        .expect(200);

      const segunda = await comoAluno('post', `${COMUNICADOS}/${id}/dispensa`)
        .send({ justificativa: 'Viagem com a família.' })
        .expect(200);

      expect(segunda.body).toMatchObject({
        status: 'DISPENSADO',
        justificativa: 'Viagem com a família.',
        dispensadoEm: (primeira.body as ItemDaResposta).dispensadoEm,
      });
    });

    it('cancelar volta a CONFIRMADO e limpa a justificativa', async () => {
      const id = await obrigatorio();
      await comoAluno('post', `${COMUNICADOS}/${id}/dispensa`)
        .send({ justificativa: JUSTIFICATIVA })
        .expect(200);

      await comoAluno('delete', `${COMUNICADOS}/${id}/dispensa`).expect(204);

      expect(await linha(id)).toMatchObject({
        status: 'CONFIRMADO',
        automatico: true,
        justificativa: null,
        dispensadoEm: null,
      });
      expect(await agenda()).toHaveLength(1);
    });

    it('cancelar sem dispensa é 204 e não muda nada', async () => {
      const id = await obrigatorio();

      await comoAluno('delete', `${COMUNICADOS}/${id}/dispensa`).expect(204);

      expect(await linha(id)).toMatchObject({ status: 'CONFIRMADO' });
    });

    it('recusa dispensar OPCIONAL com NIVEL_INCOMPATIVEL', async () => {
      const id = await publicar();

      const { body } = await comoAluno('post', `${COMUNICADOS}/${id}/dispensa`)
        .send({ justificativa: JUSTIFICATIVA })
        .expect(422);

      expect(body).toMatchObject({ codigo: 'NIVEL_INCOMPATIVEL' });
      expect(await linha(id)).toBeNull();
    });

    it('recusa campo fora do contrato', async () => {
      const id = await obrigatorio();

      await comoAluno('post', `${COMUNICADOS}/${id}/dispensa`)
        .send({ justificativa: JUSTIFICATIVA, status: 'CONFIRMADO' })
        .expect(400);
    });
  });

  describe('GET /agenda', () => {
    it('devolve lista simples, ordenada pelo início do evento', async () => {
      const depois = await obrigatorio({ titulo: 'E2E Depois', ...evento(5) });
      const antes = await obrigatorio({ titulo: 'E2E Antes', ...evento(1) });

      const itens = await agenda();

      expect(Array.isArray(itens)).toBe(true);
      expect(itens.map((item) => item.comunicado.id)).toEqual([antes, depois]);
    });

    it('de/ate recortam pelo evento que cruza o intervalo', async () => {
      const cedo = await obrigatorio({ titulo: 'E2E Cedo', ...evento(1) });
      const tarde = await obrigatorio({ titulo: 'E2E Tarde', ...evento(6) });
      const em = (horas: number): string =>
        encodeURIComponent(new Date(Date.now() + horas * HORA).toISOString());

      const soCedo = await agenda(`?de=${em(0)}&ate=${em(3)}`);
      const soTarde = await agenda(`?de=${em(4)}`);
      // Começa no meio do evento "cedo": ainda cruza.
      const cruzando = await agenda(`?de=${em(1.5)}&ate=${em(1.6)}`);

      expect(soCedo.map((item) => item.comunicado.id)).toEqual([cedo]);
      expect(soTarde.map((item) => item.comunicado.id)).toEqual([tarde]);
      expect(cruzando.map((item) => item.comunicado.id)).toEqual([cedo]);
    });

    it('visao é validado, mas não muda a resposta', async () => {
      await obrigatorio();

      for (const visao of ['mes', 'semana', 'lista']) {
        expect(await agenda(`?visao=${visao}`)).toHaveLength(1);
      }

      await comoAluno('get', `${AGENDA}?visao=ano`).expect(400);
    });

    it('recusa data inválida e parâmetro desconhecido', async () => {
      await comoAluno('get', `${AGENDA}?de=ontem`).expect(400);
      await comoAluno('get', `${AGENDA}?incluirDispensados=talvez`).expect(400);
      await comoAluno('get', `${AGENDA}?page=1`).expect(400);
    });

    it('cada aluno vê só a própria agenda', async () => {
      await obrigatorio();

      const { body } = await comoAluno('get', AGENDA, tokenAlunoFora).expect(200);

      expect(body).toEqual([]);
    });

    it('arquivado continua na agenda como histórico (§5.4)', async () => {
      const id = await obrigatorio();

      await request(amb.servidor)
        .post(`${COMUNICADOS}/${id}/arquivar`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(200);

      expect(await agenda()).toHaveLength(1);
    });
  });

  describe('GET /agenda/proximos', () => {
    it('traz no máximo 5, do mais próximo para o mais distante', async () => {
      for (let horas = 7; horas >= 1; horas -= 1) {
        await obrigatorio({ titulo: `E2E Em ${String(horas)}h`, ...evento(horas) });
      }

      const { body } = await comoAluno('get', `${AGENDA}/proximos`).expect(200);

      expect(
        (body as ItemDaResposta[]).map((item) => item.comunicado.titulo),
      ).toEqual([
        'E2E Em 1h',
        'E2E Em 2h',
        'E2E Em 3h',
        'E2E Em 4h',
        'E2E Em 5h',
      ]);
    });

    it('deixa de fora evento encerrado, dispensado e leitura pura', async () => {
      await obrigatorio({ titulo: 'E2E Encerrado', ...evento(-3) });
      const dispensado = await obrigatorio({ titulo: 'E2E Dispensado' });
      const lido = await publicar({ titulo: 'E2E Só lido' });
      const emAndamento = await obrigatorio({
        titulo: 'E2E Em andamento',
        inicioEvento: new Date(Date.now() - HORA / 2).toISOString(),
        fimEvento: new Date(Date.now() + HORA / 2).toISOString(),
      });
      const marcado = await publicar({ titulo: 'E2E Marcado', ...evento(3) });

      await comoAluno('post', `${COMUNICADOS}/${dispensado}/dispensa`)
        .send({ justificativa: JUSTIFICATIVA })
        .expect(200);
      await comoAluno('post', `${COMUNICADOS}/${lido}/leitura`).expect(200);
      await comoAluno('post', `${COMUNICADOS}/${marcado}/agenda`).expect(200);

      const { body } = await comoAluno('get', `${AGENDA}/proximos`).expect(200);

      expect(
        (body as ItemDaResposta[]).map((item) => item.comunicado.id),
      ).toEqual([emAndamento, marcado]);
    });
  });

  describe('GET /agenda/exportar.ics', () => {
    it('devolve text/calendar com os confirmados, em CRLF', async () => {
      const confirmado = await obrigatorio({
        titulo: 'E2E Simulado; turma A, B',
        local: 'Auditório',
      });
      const dispensado = await obrigatorio({ titulo: 'E2E Dispensado' });
      await comoAluno('post', `${COMUNICADOS}/${dispensado}/dispensa`)
        .send({ justificativa: JUSTIFICATIVA })
        .expect(200);

      const resposta = await comoAluno('get', `${AGENDA}/exportar.ics`)
        .buffer(true)
        .parse((res, fim) => {
          const pedacos: Buffer[] = [];
          res.on('data', (pedaco: Buffer) => pedacos.push(pedaco));
          res.on('end', () => fim(null, Buffer.concat(pedacos).toString('utf8')));
        })
        .expect(200);

      expect(resposta.headers['content-type']).toBe(
        'text/calendar; charset=utf-8',
      );
      expect(resposta.headers['content-disposition']).toContain('agenda.ics');

      const ics = resposta.body as string;
      const item = await linha(confirmado);

      expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
      expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
      expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
      expect(ics).toContain(`UID:${item?.id ?? ''}@pidge\r\n`);
      expect(ics).toContain('SUMMARY:E2E Simulado\\; turma A\\, B\r\n');
      expect(ics).toContain('LOCATION:Auditório\r\n');
      expect(ics).toMatch(/DTSTART:\d{8}T\d{6}Z\r\n/);
      expect(ics).not.toContain('E2E Dispensado');
    });
  });

  describe('convivência com o fan-out', () => {
    it('OPCIONAL lido e marcado que vira OBRIGATORIO passa a ser item automático', async () => {
      const id = await publicar();
      await comoAluno('post', `${COMUNICADOS}/${id}/leitura`).expect(200);
      await comoAluno('post', `${COMUNICADOS}/${id}/agenda`).expect(200);

      await request(amb.servidor)
        .patch(`${COMUNICADOS}/${id}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ nivel: NivelObrig.OBRIGATORIO })
        .expect(200);

      const guardado = await linha(id);
      expect(guardado).toMatchObject({ automatico: true, status: 'CONFIRMADO' });
      expect(guardado?.lidoEm).not.toBeNull();

      // Agora só sai por dispensa.
      const { body } = await comoAluno(
        'delete',
        `${COMUNICADOS}/${id}/agenda`,
      ).expect(422);
      expect(body).toMatchObject({ codigo: 'DISPENSA_NAO_PERMITIDA' });
    });

    it('INFORMATIVO só lido que vira OBRIGATORIO entra na agenda', async () => {
      const id = await publicar({ nivel: NivelObrig.INFORMATIVO });
      await comoAluno('post', `${COMUNICADOS}/${id}/leitura`).expect(200);
      expect(await agenda()).toHaveLength(0);

      await request(amb.servidor)
        .patch(`${COMUNICADOS}/${id}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ nivel: NivelObrig.OBRIGATORIO })
        .expect(200);

      expect(await agenda()).toHaveLength(1);
    });

    it('despublicar leva embora o que o aluno marcou e leu (§5.4)', async () => {
      const id = await publicar();
      await comoAluno('post', `${COMUNICADOS}/${id}/agenda`).expect(200);

      await request(amb.servidor)
        .post(`${COMUNICADOS}/${id}/despublicar`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(200);

      expect(await linha(id)).toBeNull();
    });
  });
});
