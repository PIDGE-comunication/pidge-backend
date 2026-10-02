import { NivelObrig, Papel, Serie, Turno } from '@prisma/client';
import request from 'supertest';

import {
  Ambiente,
  autenticar,
  criarUsuario,
  limparDadosDeTeste,
  subirAplicacao,
} from './ambiente';

const API = '/api/v1';
const ANO = 2026;
const HORA = 3_600_000;
const DIA = 24 * HORA;

const EMAIL_ADMIN = 'e2e.age.admin@pidge.test';
const MATRICULA_ALVO = 'ZZA9001';
const MATRICULA_FORA = 'ZZA9002';

const JUSTIFICATIVA = 'Consulta médica marcada para o mesmo horário.';

/** Janela de exibição que contém o agora e os eventos dos testes. */
const EM_EXIBICAO = {
  inicioExibicao: new Date(Date.now() - 10 * DIA).toISOString(),
  fimExibicao: new Date(Date.now() + 10 * DIA).toISOString(),
};

/** Evento que começa daqui a `emHoras` e dura uma hora. */
function evento(emHoras: number): { inicioEvento: string; fimEvento: string } {
  return {
    inicioEvento: new Date(Date.now() + emHoras * HORA).toISOString(),
    fimEvento: new Date(Date.now() + (emHoras + 1) * HORA).toISOString(),
  };
}

describe('Agenda do aluno (e2e)', () => {
  let amb: Ambiente;
  let tokenAdmin: string;
  let tokenAlvo: string;
  let tokenFora: string;
  let cursoId: string;
  let alvoId: string;

  beforeAll(async () => {
    amb = await subirAplicacao();
    await limparDadosDeTeste(amb.prisma);

    const curso = await amb.prisma.curso.create({
      data: { nome: 'E2E Curso Agenda', sigla: 'ZZA' },
    });
    cursoId = curso.id;

    await criarUsuario(amb.prisma, EMAIL_ADMIN, Papel.ADMIN);

    // Alvo: 3º ano tarde. Fora: 1º ano manhã. Sem e-mail, como na escola.
    alvoId = await matricular(MATRICULA_ALVO, Serie.TERCEIRO, Turno.TARDE);
    await matricular(MATRICULA_FORA, Serie.PRIMEIRO, Turno.MANHA);

    tokenAdmin = await autenticar(amb.servidor, EMAIL_ADMIN);
    tokenAlvo = await autenticar(amb.servidor, MATRICULA_ALVO);
    tokenFora = await autenticar(amb.servidor, MATRICULA_FORA);
  });

  afterAll(async () => {
    await limparDadosDeTeste(amb.prisma);
    await amb.app.close();
  });

  afterEach(async () => {
    // Os itens de agenda caem em cascata com o comunicado.
    await amb.prisma.comunicado.deleteMany({
      where: { titulo: { startsWith: 'E2E ' } },
    });
  });

  async function matricular(
    matricula: string,
    serie: Serie,
    turno: Turno,
  ): Promise<string> {
    const email = `e2e.age.${matricula.toLowerCase()}@pidge.test`;
    const id = await criarUsuario(amb.prisma, email, Papel.ALUNO, matricula);
    await amb.prisma.perfilAluno.create({
      data: { usuarioId: id, anoLetivo: ANO, cursoId, serie, turno },
    });
    return id;
  }

  /** Cria e publica um comunicado para o 3º ano tarde do curso de teste. */
  async function publicado(extra: Record<string, unknown>): Promise<string> {
    const { body } = await request(amb.servidor)
      .post(`${API}/comunicados`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        titulo: 'E2E Comunicado',
        corpo: '## Conteúdo',
        ...EM_EXIBICAO,
        segmentos: [{ cursoId, serie: Serie.TERCEIRO, turno: Turno.TARDE }],
        ...extra,
      })
      .expect(201);

    const id = (body as { id: string }).id;

    await request(amb.servidor)
      .post(`${API}/comunicados/${id}/publicar`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({})
      .expect(200);

    return id;
  }

  const obrigatorio = (emHoras = 2, extra: Record<string, unknown> = {}) =>
    publicado({ nivel: NivelObrig.OBRIGATORIO, ...evento(emHoras), ...extra });

  const opcional = (emHoras = 2, extra: Record<string, unknown> = {}) =>
    publicado({ nivel: NivelObrig.OPCIONAL, ...evento(emHoras), ...extra });

  const informativo = () => publicado({ nivel: NivelObrig.INFORMATIVO });

  const como = (token: string) => ({
    get: (rota: string) =>
      request(amb.servidor)
        .get(`${API}${rota}`)
        .set('Authorization', `Bearer ${token}`),
    post: (rota: string, corpo: object = {}) =>
      request(amb.servidor)
        .post(`${API}${rota}`)
        .set('Authorization', `Bearer ${token}`)
        .send(corpo),
    delete: (rota: string) =>
      request(amb.servidor)
        .delete(`${API}${rota}`)
        .set('Authorization', `Bearer ${token}`),
  });

  const itemDoAlvo = (comunicadoId: string) =>
    amb.prisma.itemAgenda.findUnique({
      where: { alunoId_comunicadoId: { alunoId: alvoId, comunicadoId } },
    });

  /** Ids dos comunicados que `GET /agenda` devolve, na ordem da resposta. */
  async function agendaDoAlvo(query = ''): Promise<string[]> {
    const { body } = await como(tokenAlvo).get(`/agenda${query}`).expect(200);

    return (body as { dados: { comunicado: { id: string } }[] }).dados.map(
      (item) => item.comunicado.id,
    );
  }

  describe('acesso', () => {
    it('gestão não tem agenda: todas as rotas são só de ALUNO (§7)', async () => {
      const id = await opcional();
      const admin = como(tokenAdmin);

      const respostas = await Promise.all([
        admin.get('/agenda'),
        admin.get('/agenda/proximos'),
        admin.get('/agenda/exportar.ics'),
        admin.post(`/comunicados/${id}/agenda`),
        admin.delete(`/comunicados/${id}/agenda`),
        admin.post(`/comunicados/${id}/dispensa`, {
          justificativa: JUSTIFICATIVA,
        }),
        admin.delete(`/comunicados/${id}/dispensa`),
        admin.post(`/comunicados/${id}/leitura`),
      ]);

      for (const resposta of respostas) {
        expect(resposta.status).toBe(403);
        expect(resposta.body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
      }
    });

    it('exige autenticação', async () => {
      await request(amb.servidor).get(`${API}/agenda`).expect(401);
    });

    it('aluno de fora do público não age sobre o comunicado', async () => {
      const idOpcional = await opcional();
      const idObrigatorio = await obrigatorio(4);
      const fora = como(tokenFora);

      const respostas = await Promise.all([
        fora.post(`/comunicados/${idOpcional}/agenda`),
        fora.delete(`/comunicados/${idOpcional}/agenda`),
        fora.post(`/comunicados/${idObrigatorio}/dispensa`, {
          justificativa: JUSTIFICATIVA,
        }),
        fora.delete(`/comunicados/${idObrigatorio}/dispensa`),
        fora.post(`/comunicados/${idOpcional}/leitura`),
      ]);

      for (const resposta of respostas) {
        expect(resposta.status).toBe(403);
        expect(resposta.body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
      }
      expect(
        await amb.prisma.itemAgenda.count({
          where: { aluno: { matricula: MATRICULA_FORA } },
        }),
      ).toBe(0);
    });

    it('404 para comunicado inexistente', async () => {
      const { body } = await como(tokenAlvo)
        .post('/comunicados/00000000-0000-4000-8000-000000000000/agenda')
        .expect(404);

      expect(body).toMatchObject({ codigo: 'COMUNICADO_NAO_ENCONTRADO' });
    });

    it('aluno não age sobre rascunho, nem sendo do público', async () => {
      const { body: rascunho } = await como(tokenAdmin)
        .post('/comunicados', {
          titulo: 'E2E Rascunho',
          corpo: 'x',
          nivel: NivelObrig.OPCIONAL,
          ...EM_EXIBICAO,
          ...evento(2),
          segmentos: [{ cursoId, serie: Serie.TERCEIRO, turno: Turno.TARDE }],
        })
        .expect(201);

      await como(tokenAlvo)
        .post(`/comunicados/${(rascunho as { id: string }).id}/agenda`)
        .expect(403);
    });
  });

  describe('POST /comunicados/:id/leitura', () => {
    it('cria o item em INFORMATIVO, e ele não entra na agenda (§5.8.1)', async () => {
      const id = await informativo();

      const { body } = await como(tokenAlvo)
        .post(`/comunicados/${id}/leitura`)
        .expect(200);

      expect(body).toMatchObject({
        status: 'CONFIRMADO',
        automatico: false,
        marcadoEm: null,
        comunicado: { id, nivel: 'INFORMATIVO' },
      });
      expect(body.lidoEm).toEqual(expect.any(String));
      expect(await agendaDoAlvo()).toEqual([]);
    });

    it('ler um OPCIONAL não marcado também não o põe na agenda', async () => {
      const id = await opcional();

      await como(tokenAlvo).post(`/comunicados/${id}/leitura`).expect(200);

      expect(await agendaDoAlvo()).toEqual([]);
      const proximos = await como(tokenAlvo).get('/agenda/proximos').expect(200);
      expect(proximos.body).toEqual([]);
    });

    it('em OBRIGATORIO grava lidoEm no item do fan-out, sem criar outro', async () => {
      const id = await obrigatorio();
      const antes = await itemDoAlvo(id);

      await como(tokenAlvo).post(`/comunicados/${id}/leitura`).expect(200);

      const depois = await itemDoAlvo(id);
      expect(depois?.id).toBe(antes?.id);
      expect(depois?.automatico).toBe(true);
      expect(depois?.lidoEm).not.toBeNull();
    });

    it('vale a primeira leitura: reler não muda a data', async () => {
      const id = await informativo();

      const primeira = await como(tokenAlvo)
        .post(`/comunicados/${id}/leitura`)
        .expect(200);
      const segunda = await como(tokenAlvo)
        .post(`/comunicados/${id}/leitura`)
        .expect(200);

      expect(segunda.body.lidoEm).toBe(primeira.body.lidoEm);
      expect(segunda.body.id).toBe(primeira.body.id);
    });
  });

  describe('POST /comunicados/:id/agenda', () => {
    it('marca um OPCIONAL: preenche marcadoEm e o item entra na agenda', async () => {
      const id = await opcional();

      const { body } = await como(tokenAlvo)
        .post(`/comunicados/${id}/agenda`)
        .expect(200);

      expect(body).toMatchObject({
        status: 'CONFIRMADO',
        automatico: false,
        comunicado: { id, nivel: 'OPCIONAL' },
      });
      expect(body.marcadoEm).toEqual(expect.any(String));
      expect(await agendaDoAlvo()).toEqual([id]);
    });

    it('é idempotente: marcar de novo devolve o mesmo item, com a mesma data', async () => {
      const id = await opcional();

      const primeira = await como(tokenAlvo)
        .post(`/comunicados/${id}/agenda`)
        .expect(200);
      const segunda = await como(tokenAlvo)
        .post(`/comunicados/${id}/agenda`)
        .expect(200);

      expect(segunda.body).toEqual(primeira.body);
      expect(await amb.prisma.itemAgenda.count({ where: { comunicadoId: id } })).toBe(1);
    });

    it('marcar o que já tinha sido lido aproveita a linha e preserva o lidoEm', async () => {
      const id = await opcional();

      const leitura = await como(tokenAlvo)
        .post(`/comunicados/${id}/leitura`)
        .expect(200);
      const marcacao = await como(tokenAlvo)
        .post(`/comunicados/${id}/agenda`)
        .expect(200);

      expect(marcacao.body.id).toBe(leitura.body.id);
      expect(marcacao.body.lidoEm).toBe(leitura.body.lidoEm);
    });

    it.each([
      ['INFORMATIVO', () => informativo()],
      ['OBRIGATORIO', () => obrigatorio()],
    ])('recusa %s com 422 NIVEL_INCOMPATIVEL', async (nivel, criar) => {
      const id = await criar();

      const { body } = await como(tokenAlvo)
        .post(`/comunicados/${id}/agenda`)
        .expect(422);

      expect(body).toMatchObject({
        codigo: 'NIVEL_INCOMPATIVEL',
        detalhes: { nivel },
      });
    });

    it('recusa OPCIONAL sem evento: sem evento não entra na agenda (§2.1)', async () => {
      const id = await publicado({ nivel: NivelObrig.OPCIONAL });

      const { body } = await como(tokenAlvo)
        .post(`/comunicados/${id}/agenda`)
        .expect(422);

      expect(body).toMatchObject({ codigo: 'NIVEL_INCOMPATIVEL' });
      expect(await itemDoAlvo(id)).toBeNull();
    });
  });

  describe('DELETE /comunicados/:id/agenda', () => {
    it('zera marcadoEm sem apagar a linha: o lidoEm sobrevive', async () => {
      const id = await opcional();
      await como(tokenAlvo).post(`/comunicados/${id}/leitura`).expect(200);
      await como(tokenAlvo).post(`/comunicados/${id}/agenda`).expect(200);

      await como(tokenAlvo).delete(`/comunicados/${id}/agenda`).expect(204);

      const item = await itemDoAlvo(id);
      expect(item).not.toBeNull();
      expect(item?.marcadoEm).toBeNull();
      expect(item?.lidoEm).not.toBeNull();
      expect(await agendaDoAlvo()).toEqual([]);
    });

    it('desmarcar o que não estava marcado é 204, sem criar nada', async () => {
      const id = await opcional();

      await como(tokenAlvo).delete(`/comunicados/${id}/agenda`).expect(204);

      expect(await itemDoAlvo(id)).toBeNull();
    });

    it('OBRIGATORIO responde 422 DISPENSA_NAO_PERMITIDA e o item fica (§6.4)', async () => {
      const id = await obrigatorio();

      const { body } = await como(tokenAlvo)
        .delete(`/comunicados/${id}/agenda`)
        .expect(422);

      expect(body).toMatchObject({ codigo: 'DISPENSA_NAO_PERMITIDA' });
      expect((await itemDoAlvo(id))?.status).toBe('CONFIRMADO');
    });
  });

  describe('POST /comunicados/:id/dispensa', () => {
    it.each([
      ['sem corpo', {}],
      ['vazia', { justificativa: '' }],
      ['com 9 caracteres', { justificativa: '123456789' }],
      ['só com espaços', { justificativa: ' '.repeat(12) }],
    ])('justificativa %s é 422 JUSTIFICATIVA_OBRIGATORIA', async (_, corpo) => {
      const id = await obrigatorio();

      const { body } = await como(tokenAlvo)
        .post(`/comunicados/${id}/dispensa`, corpo)
        .expect(422);

      expect(body).toMatchObject({ codigo: 'JUSTIFICATIVA_OBRIGATORIA' });
      expect((await itemDoAlvo(id))?.status).toBe('CONFIRMADO');
    });

    it('muda para DISPENSADO, guarda a justificativa e não apaga o item', async () => {
      const id = await obrigatorio();
      const antes = await itemDoAlvo(id);

      const { body } = await como(tokenAlvo)
        .post(`/comunicados/${id}/dispensa`, { justificativa: JUSTIFICATIVA })
        .expect(200);

      expect(body).toMatchObject({
        id: antes?.id,
        status: 'DISPENSADO',
        automatico: true,
        justificativa: JUSTIFICATIVA,
      });
      expect(body.dispensadoEm).toEqual(expect.any(String));
    });

    it('dispensado some da agenda padrão e volta com incluirDispensados', async () => {
      const id = await obrigatorio();
      await como(tokenAlvo)
        .post(`/comunicados/${id}/dispensa`, { justificativa: JUSTIFICATIVA })
        .expect(200);

      expect(await agendaDoAlvo()).toEqual([]);
      expect(await agendaDoAlvo('?incluirDispensados=false')).toEqual([]);
      expect(await agendaDoAlvo('?incluirDispensados=true')).toEqual([id]);
    });

    it.each([
      ['INFORMATIVO', () => informativo()],
      ['OPCIONAL', () => opcional()],
    ])('recusa %s com 422 NIVEL_INCOMPATIVEL', async (_, criar) => {
      const id = await criar();

      const { body } = await como(tokenAlvo)
        .post(`/comunicados/${id}/dispensa`, { justificativa: JUSTIFICATIVA })
        .expect(422);

      expect(body).toMatchObject({ codigo: 'NIVEL_INCOMPATIVEL' });
      expect(await itemDoAlvo(id)).toBeNull();
    });

    it('rejeita campo desconhecido (forbidNonWhitelisted)', async () => {
      const id = await obrigatorio();

      await como(tokenAlvo)
        .post(`/comunicados/${id}/dispensa`, {
          justificativa: JUSTIFICATIVA,
          status: 'CONFIRMADO',
        })
        .expect(400);
    });

    it('a dispensa sobrevive a uma nova sincronização do fan-out', async () => {
      const id = await obrigatorio();
      await como(tokenAlvo)
        .post(`/comunicados/${id}/dispensa`, { justificativa: JUSTIFICATIVA })
        .expect(200);

      // Editar um publicado re-sincroniza a agenda (§5.4).
      await request(amb.servidor)
        .patch(`${API}/comunicados/${id}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ titulo: 'E2E Comunicado editado' })
        .expect(200);

      expect(await itemDoAlvo(id)).toMatchObject({
        status: 'DISPENSADO',
        justificativa: JUSTIFICATIVA,
      });
    });
  });

  describe('DELETE /comunicados/:id/dispensa', () => {
    it('volta a CONFIRMADO e limpa a justificativa', async () => {
      const id = await obrigatorio();
      await como(tokenAlvo)
        .post(`/comunicados/${id}/dispensa`, { justificativa: JUSTIFICATIVA })
        .expect(200);

      await como(tokenAlvo).delete(`/comunicados/${id}/dispensa`).expect(204);

      expect(await itemDoAlvo(id)).toMatchObject({
        status: 'CONFIRMADO',
        justificativa: null,
        dispensadoEm: null,
        automatico: true,
      });
      expect(await agendaDoAlvo()).toEqual([id]);
    });

    it('sem dispensa para cancelar é 204 e não muda nada', async () => {
      const id = await obrigatorio();

      await como(tokenAlvo).delete(`/comunicados/${id}/dispensa`).expect(204);

      expect((await itemDoAlvo(id))?.status).toBe('CONFIRMADO');
    });
  });

  describe('GET /agenda', () => {
    it('devolve o envelope da §4 com o comunicado embutido', async () => {
      const id = await obrigatorio(2, { local: 'Bloco C' });

      const { body } = await como(tokenAlvo).get('/agenda').expect(200);

      expect(body.meta).toEqual({ page: 1, limite: 20, total: 1, totalPaginas: 1 });
      expect(Object.keys(body.dados[0]).sort()).toEqual([
        'automatico',
        'comunicado',
        'criadoEm',
        'dispensadoEm',
        'id',
        'justificativa',
        'lidoEm',
        'marcadoEm',
        'status',
      ]);
      expect(body.dados[0].comunicado).toMatchObject({
        id,
        titulo: 'E2E Comunicado',
        nivel: 'OBRIGATORIO',
        local: 'Bloco C',
      });
      expect(Object.keys(body.dados[0].comunicado).sort()).toEqual([
        'fimEvento',
        'id',
        'inicioEvento',
        'local',
        'nivel',
        'titulo',
      ]);
    });

    it('junta obrigatório e opcional marcado, do evento mais próximo ao mais distante', async () => {
      const depois = await obrigatorio(30);
      const antes = await opcional(3);
      const naoMarcado = await opcional(5);
      await como(tokenAlvo).post(`/comunicados/${antes}/agenda`).expect(200);
      await como(tokenAlvo).post(`/comunicados/${naoMarcado}/leitura`).expect(200);

      expect(await agendaDoAlvo()).toEqual([antes, depois]);
      expect(await agendaDoAlvo('?ordem=desc')).toEqual([depois, antes]);
    });

    it('a agenda é de cada um: o aluno de fora não vê nada', async () => {
      await obrigatorio();

      const { body } = await como(tokenFora).get('/agenda').expect(200);

      expect(body.dados).toEqual([]);
    });

    it('de/ate recortam pela janela do evento, por sobreposição', async () => {
      const perto = await obrigatorio(2);
      const longe = await obrigatorio(72);
      const em = (horas: number): string =>
        encodeURIComponent(new Date(Date.now() + horas * HORA).toISOString());

      expect(await agendaDoAlvo(`?de=${em(0)}&ate=${em(24)}`)).toEqual([perto]);
      expect(await agendaDoAlvo(`?de=${em(48)}`)).toEqual([longe]);
      expect(await agendaDoAlvo(`?ate=${em(1)}`)).toEqual([]);
      // Janela que pega o evento pelo meio também o traz.
      expect(await agendaDoAlvo(`?de=${em(2.5)}&ate=${em(2.6)}`)).toEqual([perto]);
    });

    it('visao é validada, mas não muda o resultado', async () => {
      const id = await obrigatorio();

      for (const visao of ['mes', 'semana', 'lista']) {
        expect(await agendaDoAlvo(`?visao=${visao}`)).toEqual([id]);
      }

      await como(tokenAlvo).get('/agenda?visao=ano').expect(400);
    });

    it('recusa data ilegível e incluirDispensados que não é booleano', async () => {
      await como(tokenAlvo).get('/agenda?de=ontem').expect(400);
      await como(tokenAlvo).get('/agenda?incluirDispensados=talvez').expect(400);
    });

    it('pagina', async () => {
      const primeiro = await obrigatorio(2);
      const segundo = await obrigatorio(4);

      expect(await agendaDoAlvo('?limite=1')).toEqual([primeiro]);
      expect(await agendaDoAlvo('?limite=1&page=2')).toEqual([segundo]);
    });

    it('comunicado excluído ou despublicado sai da agenda', async () => {
      const excluido = await obrigatorio(2);
      const despublicado = await obrigatorio(4);

      await request(amb.servidor)
        .delete(`${API}/comunicados/${excluido}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(204);
      await como(tokenAdmin)
        .post(`/comunicados/${despublicado}/despublicar`)
        .expect(200);

      expect(await agendaDoAlvo()).toEqual([]);
    });
  });

  describe('GET /agenda/proximos', () => {
    it('traz no máximo 5, só confirmados, em ordem de evento', async () => {
      const ids: string[] = [];
      for (const emHoras of [2, 4, 6, 8, 10, 12, 14]) {
        ids.push(await obrigatorio(emHoras));
      }
      // O segundo é dispensado e cede a vez ao sexto.
      await como(tokenAlvo)
        .post(`/comunicados/${ids[1]}/dispensa`, { justificativa: JUSTIFICATIVA })
        .expect(200);

      const { body } = await como(tokenAlvo).get('/agenda/proximos').expect(200);

      expect(
        (body as { comunicado: { id: string } }[]).map((i) => i.comunicado.id),
      ).toEqual([ids[0], ids[2], ids[3], ids[4], ids[5]]);
    });

    it('evento em andamento ainda é próximo; evento encerrado não', async () => {
      const emAndamento = await publicado({
        nivel: NivelObrig.OBRIGATORIO,
        inicioEvento: new Date(Date.now() - HORA).toISOString(),
        fimEvento: new Date(Date.now() + HORA).toISOString(),
      });
      await publicado({
        nivel: NivelObrig.OBRIGATORIO,
        inicioEvento: new Date(Date.now() - 3 * HORA).toISOString(),
        fimEvento: new Date(Date.now() - 2 * HORA).toISOString(),
      });

      const { body } = await como(tokenAlvo).get('/agenda/proximos').expect(200);

      expect(
        (body as { comunicado: { id: string } }[]).map((i) => i.comunicado.id),
      ).toEqual([emAndamento]);
    });
  });

  describe('GET /agenda/exportar.ics', () => {
    /** Supertest não interpreta text/calendar: lê o corpo cru, com os CRLF. */
    async function baixarIcs(): Promise<{ texto: string; tipo: string }> {
      const resposta = await como(tokenAlvo)
        .get('/agenda/exportar.ics')
        .buffer(true)
        .parse((res, feito) => {
          const pedacos: Buffer[] = [];
          res.on('data', (pedaco: Buffer) => pedacos.push(pedaco));
          res.on('end', () => feito(null, Buffer.concat(pedacos)));
        })
        .expect(200);

      return {
        texto: (resposta.body as Buffer).toString('utf8'),
        tipo: String(resposta.headers['content-type']),
      };
    }

    it('responde text/calendar com CRLF em toda linha', async () => {
      await obrigatorio();

      const { texto, tipo } = await baixarIcs();

      expect(tipo).toBe('text/calendar; charset=utf-8');
      expect(texto.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
      expect(texto.endsWith('END:VCALENDAR\r\n')).toBe(true);
      expect(texto.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    });

    it('monta o VEVENT em UTC, com escape no SUMMARY e no LOCATION', async () => {
      const inicio = new Date(Date.now() + 2 * HORA);
      const fim = new Date(Date.now() + 3 * HORA);
      const id = await publicado({
        titulo: 'E2E Prova; 2ª chamada, turma B',
        nivel: NivelObrig.OBRIGATORIO,
        inicioEvento: inicio.toISOString(),
        fimEvento: fim.toISOString(),
        local: 'Bloco C, salas 12; 13',
      });
      const emUtc = (data: Date): string =>
        data.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

      const linhas = (await baixarIcs()).texto.split('\r\n');

      expect(linhas).toEqual(
        expect.arrayContaining([
          'BEGIN:VEVENT',
          `UID:${id}@pidge`,
          `DTSTART:${emUtc(inicio)}`,
          `DTEND:${emUtc(fim)}`,
          'SUMMARY:E2E Prova\\; 2ª chamada\\, turma B',
          'LOCATION:Bloco C\\, salas 12\\; 13',
          'END:VEVENT',
        ]),
      );
      expect(linhas.find((l) => l.startsWith('DTSTAMP:'))).toMatch(
        /^DTSTAMP:\d{8}T\d{6}Z$/,
      );
    });

    it('o UID é o mesmo em duas chamadas', async () => {
      await obrigatorio();
      const uid = (texto: string): string | undefined =>
        texto.split('\r\n').find((linha) => linha.startsWith('UID:'));

      const primeira = uid((await baixarIcs()).texto);
      const segunda = uid((await baixarIcs()).texto);

      expect(primeira).toBeDefined();
      expect(segunda).toBe(primeira);
    });

    it('só entram CONFIRMADO que estão na agenda', async () => {
      const confirmado = await obrigatorio(2);
      const dispensado = await obrigatorio(4);
      const marcado = await opcional(6);
      const soLido = await opcional(8);
      await como(tokenAlvo)
        .post(`/comunicados/${dispensado}/dispensa`, {
          justificativa: JUSTIFICATIVA,
        })
        .expect(200);
      await como(tokenAlvo).post(`/comunicados/${marcado}/agenda`).expect(200);
      await como(tokenAlvo).post(`/comunicados/${soLido}/leitura`).expect(200);

      const uids = (await baixarIcs()).texto
        .split('\r\n')
        .filter((linha) => linha.startsWith('UID:'));

      expect(uids).toEqual([`UID:${confirmado}@pidge`, `UID:${marcado}@pidge`]);
    });

    it('agenda vazia ainda é um calendário válido', async () => {
      const { texto } = await baixarIcs();

      expect(texto).toBe(
        'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n' +
          'PRODID:-//Pidge//Agenda do aluno//PT-BR\r\nEND:VCALENDAR\r\n',
      );
    });
  });

  describe('GET /usuarios/:id/agenda (auditoria) converge com a agenda', () => {
    it('usa a mesma serialização e mostra também o registro de leitura', async () => {
      const id = await informativo();
      await como(tokenAlvo).post(`/comunicados/${id}/leitura`).expect(200);

      const emailSa = 'e2e.age.sa@pidge.test';
      await criarUsuario(amb.prisma, emailSa, Papel.SUPER_ADMIN);
      const tokenSa = await autenticar(amb.servidor, emailSa);

      const { body } = await como(tokenSa)
        .get(`/usuarios/${alvoId}/agenda`)
        .expect(200);

      expect(body.dados).toHaveLength(1);
      expect(body.dados[0]).toMatchObject({
        automatico: false,
        marcadoEm: null,
        comunicado: { id },
      });
      expect(body.dados[0].lidoEm).toEqual(expect.any(String));
    });
  });
});
