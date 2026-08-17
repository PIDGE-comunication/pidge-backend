import { Papel } from '@prisma/client';
import request from 'supertest';

import {
  Ambiente,
  autenticar,
  criarUsuario,
  limparDadosDeTeste,
  subirAplicacao,
} from './ambiente';

const BASE = '/api/v1/anos-letivos';
const EMAIL_SA = 'e2e.anos.sa@pidge.test';
const EMAIL_ADMIN = 'e2e.anos.admin@pidge.test';

/** Anos fora do alcance do seed, para não mexer no 2026. */
const ANO_A = 2091;
const ANO_B = 2092;

describe('Anos letivos (e2e)', () => {
  let amb: Ambiente;
  let tokenSa: string;
  let tokenAdmin: string;

  beforeAll(async () => {
    amb = await subirAplicacao();
    await limparDadosDeTeste(amb.prisma);
    await limparAnosDeTeste();

    await criarUsuario(amb.prisma, EMAIL_SA, Papel.SUPER_ADMIN);
    await criarUsuario(amb.prisma, EMAIL_ADMIN, Papel.ADMIN);

    tokenSa = await autenticar(amb.servidor, EMAIL_SA);
    tokenAdmin = await autenticar(amb.servidor, EMAIL_ADMIN);
  });

  afterAll(async () => {
    await restaurarCorrente();
    await limparAnosDeTeste();
    await limparDadosDeTeste(amb.prisma);
    await amb.app.close();
  });

  afterEach(async () => {
    await limparAnosDeTeste();
    await restaurarCorrente();
  });

  async function limparAnosDeTeste(): Promise<void> {
    await amb.prisma.anoLetivo.deleteMany({ where: { ano: { gte: 2090 } } });
  }

  /** Devolve o 2026 do seed ao posto de corrente. */
  async function restaurarCorrente(): Promise<void> {
    await amb.prisma.anoLetivo.updateMany({
      where: { ano: { not: 2026 } },
      data: { corrente: false },
    });
    await amb.prisma.anoLetivo.updateMany({
      where: { ano: 2026 },
      data: { corrente: true },
    });
  }

  const criar = (ano: number): request.Test =>
    request(amb.servidor)
      .post(BASE)
      .set('Authorization', `Bearer ${tokenSa}`)
      .send({
        ano,
        inicioEm: `${ano}-02-01T00:00:00-03:00`,
        fimEm: `${ano}-12-20T23:59:00-03:00`,
      });

  describe('leitura', () => {
    it('exige autenticação', async () => {
      await request(amb.servidor).get(BASE).expect(401);
    });

    it('está aberta a qualquer papel autenticado', async () => {
      const { body } = await request(amb.servidor)
        .get(BASE)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(200);

      expect(Array.isArray(body)).toBe(true);
    });

    it('devolve o ano corrente do seed', async () => {
      const { body } = await request(amb.servidor)
        .get(`${BASE}/corrente`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(200);

      expect(body).toMatchObject({ ano: 2026, corrente: true });
    });
  });

  describe('POST /anos-letivos', () => {
    it('recusa quem não é Super Admin', async () => {
      const { body } = await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({
          ano: ANO_A,
          inicioEm: `${ANO_A}-02-01T00:00:00-03:00`,
          fimEm: `${ANO_A}-12-20T00:00:00-03:00`,
        })
        .expect(403);

      expect(body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
    });

    it('cria sem virar o corrente automaticamente', async () => {
      const { body } = await criar(ANO_A).expect(201);

      expect(body).toMatchObject({ ano: ANO_A, corrente: false });

      const { body: corrente } = await request(amb.servidor)
        .get(`${BASE}/corrente`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(200);
      expect(corrente.ano).toBe(2026);
    });

    it('recusa ano repetido', async () => {
      await criar(ANO_A).expect(201);

      const { body } = await criar(ANO_A).expect(409);
      expect(body).toMatchObject({ codigo: 'ANO_LETIVO_DUPLICADO' });
    });

    it('recusa janela invertida com JANELA_INVALIDA da tabela 4.1', async () => {
      const { body } = await request(amb.servidor)
        .post(BASE)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({
          ano: ANO_A,
          inicioEm: `${ANO_A}-12-20T00:00:00-03:00`,
          fimEm: `${ANO_A}-02-01T00:00:00-03:00`,
        })
        .expect(422);

      expect(body).toMatchObject({ codigo: 'JANELA_INVALIDA' });
    });
  });

  describe('POST /anos-letivos/:ano/tornar-corrente', () => {
    it('vira o ano e desmarca o anterior', async () => {
      await criar(ANO_A).expect(201);

      const { body } = await request(amb.servidor)
        .post(`${BASE}/${ANO_A}/tornar-corrente`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(201);

      expect(body).toMatchObject({ ano: ANO_A, corrente: true });

      const correntes = await amb.prisma.anoLetivo.findMany({
        where: { corrente: true },
      });
      expect(correntes.map((a) => a.ano)).toEqual([ANO_A]);
    });

    it('mantém exatamente um corrente depois de várias viradas', async () => {
      await criar(ANO_A).expect(201);
      await criar(ANO_B).expect(201);

      for (const ano of [ANO_A, ANO_B, ANO_A]) {
        await request(amb.servidor)
          .post(`${BASE}/${ano}/tornar-corrente`)
          .set('Authorization', `Bearer ${tokenSa}`)
          .expect(201);
      }

      expect(
        await amb.prisma.anoLetivo.count({ where: { corrente: true } }),
      ).toBe(1);
    });

    it('devolve 404 para ano não cadastrado', async () => {
      const { body } = await request(amb.servidor)
        .post(`${BASE}/2099/tornar-corrente`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(404);

      expect(body).toMatchObject({ codigo: 'ANO_LETIVO_NAO_ENCONTRADO' });
    });

    it('recusa quem não é Super Admin', async () => {
      await criar(ANO_A).expect(201);

      await request(amb.servidor)
        .post(`${BASE}/${ANO_A}/tornar-corrente`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(403);
    });
  });

  describe('PATCH /anos-letivos/:ano', () => {
    it('atualiza as datas', async () => {
      await criar(ANO_A).expect(201);

      const { body } = await request(amb.servidor)
        .patch(`${BASE}/${ANO_A}`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({ fimEm: `${ANO_A}-12-15T00:00:00-03:00` })
        .expect(200);

      expect(new Date(body.fimEm).getUTCMonth()).toBe(11);
    });

    it('recusa deixar a janela invertida', async () => {
      await criar(ANO_A).expect(201);

      await request(amb.servidor)
        .patch(`${BASE}/${ANO_A}`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .send({ fimEm: `${ANO_A}-01-01T00:00:00-03:00` })
        .expect(422);
    });
  });
});
