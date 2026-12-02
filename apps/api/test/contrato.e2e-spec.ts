import { Papel } from '@prisma/client';
import request from 'supertest';

import {
  Ambiente,
  autenticar,
  criarUsuario,
  limparDadosDeTeste,
  subirAplicacao,
} from './ambiente';
import { TAMANHO_MAXIMO_DO_CORPO } from '../src/comunicados/dto/comunicado.dto';

const API = '/api/v1';
const EMAIL = 'e2e.contrato@pidge.test';

interface Erro {
  codigo: string;
  mensagem: string;
  timestamp: string;
  detalhes: { mensagens?: string[]; campos?: Record<string, string[]> } | null;
}

describe('Contrato (e2e)', () => {
  let amb: Ambiente;
  let token: string;

  beforeAll(async () => {
    amb = await subirAplicacao();
    await limparDadosDeTeste(amb.prisma);
    await criarUsuario(amb.prisma, EMAIL, Papel.ADMIN);
    token = await autenticar(amb.servidor, EMAIL);
  });

  afterAll(async () => {
    await limparDadosDeTeste(amb.prisma);
    await amb.app.close();
  });

  const criar = (extra: object) =>
    request(amb.servidor)
      .post(`${API}/comunicados`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        titulo: 'E2E Contrato',
        corpo: 'Texto',
        nivel: 'INFORMATIVO',
        inicioExibicao: '2027-03-01T08:00:00-03:00',
        fimExibicao: '2027-03-10T08:00:00-03:00',
        segmentos: [{}],
        ...extra,
      });

  it('erro de validação vem por campo e em português, inclusive aninhado', async () => {
    const { body } = await criar({
      titulo: '',
      segmentos: [{ serie: 'QUARTO' }],
      intruso: 1,
    }).expect(400);

    expect((body as Erro).detalhes?.campos).toEqual({
      titulo: ['O título é obrigatório.'],
      'segmentos.0.serie': ['serie inválida.'],
      intruso: ['Campo não aceito.'],
    });
  });

  it('o corpo tem limite, e o limite exato passa', async () => {
    const { body } = await criar({
      corpo: 'a'.repeat(TAMANHO_MAXIMO_DO_CORPO + 1),
    }).expect(400);
    expect((body as Erro).detalhes?.campos).toEqual({
      corpo: ['Deve ter no máximo 10000 caracteres.'],
    });

    await criar({ corpo: 'a'.repeat(TAMANHO_MAXIMO_DO_CORPO) }).expect(201);
  });

  it('datas saem em UTC com Z, seja qual for o fuso de entrada', async () => {
    const { body } = await criar({}).expect(201);
    expect((body as { inicioExibicao: string }).inicioExibicao).toBe(
      '2027-03-01T11:00:00.000Z',
    );
  });

  it('o timestamp do erro também é UTC', async () => {
    const { body } = await request(amb.servidor).get(`${API}/cursos`).expect(401);
    expect((body as Erro).timestamp).toMatch(/^\d{4}-.*T.*Z$/);
  });

  it.each([
    ['/comunicados/nao-e-uuid', 400, 'Parâmetro da rota inválido.'],
    ['/nao-existe', 404, 'Rota não encontrada.'],
  ])('mensagem do framework em português: %s', async (rota, status, mensagem) => {
    const { body } = await request(amb.servidor)
      .get(`${API}${rota}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(status);
    expect((body as Erro).mensagem).toBe(mensagem);
  });

  it('JSON malformado responde em português', async () => {
    const { body } = await request(amb.servidor)
      .post(`${API}/auth/login`)
      .set('Content-Type', 'application/json')
      .send('{"a":')
      .expect(400);
    expect((body as Erro).mensagem).toBe('O corpo da requisição não é um JSON válido.');
  });
});
