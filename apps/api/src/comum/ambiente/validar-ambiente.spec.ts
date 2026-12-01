import { resolve } from 'node:path';

import { exigirAmbienteValido, problemasDoAmbiente } from './validar-ambiente';

const DESENVOLVIMENTO = {
  DATABASE_URL: 'postgresql://pidge:senha@localhost:5432/pidge',
  JWT_SECRET: 'curto',
};

const PRODUCAO = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://pidge:senha-real@postgres:5432/pidge',
  JWT_SECRET: 'x'.repeat(48),
  CORS_ORIGIN: 'https://pidge.example',
  UPLOADS_DIR: resolve('/var/lib/pidge/uploads'),
};

describe('problemasDoAmbiente', () => {
  it('aceita o mínimo em desenvolvimento', () => {
    expect(problemasDoAmbiente(DESENVOLVIMENTO)).toEqual([]);
  });

  it('aceita uma produção completa', () => {
    expect(problemasDoAmbiente(PRODUCAO)).toEqual([]);
  });

  it.each([
    ['DATABASE_URL', ''],
    ['DATABASE_URL', 'mysql://x'],
    ['JWT_SECRET', '  '],
    ['NODE_ENV', 'prodution'],
    ['API_PORT', 'abc'],
    ['API_PORT', '0'],
    ['JWT_EXPIRACAO_MINUTOS', '1.5'],
    ['PROXIES_CONFIAVEIS', '-1'],
    ['PROXIES_CONFIAVEIS', 'true'],
    ['CORS_ORIGIN', '*'],
  ])('recusa %s = "%s" em qualquer ambiente', (nome, valor) => {
    const problemas = problemasDoAmbiente({ ...DESENVOLVIMENTO, [nome]: valor });
    expect(problemas).toHaveLength(1);
    expect(problemas[0]).toContain(nome);
  });

  it.each([
    ['JWT_SECRET', 'curto'],
    ['JWT_SECRET', 'troque-por-um-segredo-longo-e-aleatorio'],
    ['DATABASE_URL', 'postgresql://pidge:troque-esta-senha@postgres/pidge'],
    ['CORS_ORIGIN', undefined],
    ['CORS_ORIGIN', 'http://pidge.example'],
    ['CORS_ORIGIN', 'https://pidge.example/'],
    ['UPLOADS_DIR', undefined],
    ['UPLOADS_DIR', 'uploads'],
  ])('recusa %s = "%s" em produção', (nome, valor) => {
    const problemas = problemasDoAmbiente({ ...PRODUCAO, [nome]: valor });
    expect(problemas).toHaveLength(1);
    expect(problemas[0]).toContain(nome);
  });
});

describe('exigirAmbienteValido', () => {
  it('lista todos os problemas de uma vez', () => {
    expect(() => exigirAmbienteValido({})).toThrow(
      /DATABASE_URL[\s\S]*JWT_SECRET/,
    );
  });

  it('não repete o valor na mensagem, que vai para o log', () => {
    let mensagem = '';
    try {
      exigirAmbienteValido({ ...PRODUCAO, JWT_SECRET: 'segredo-vazado' });
    } catch (erro) {
      mensagem = (erro as Error).message;
    }

    expect(mensagem).toContain('JWT_SECRET');
    expect(mensagem).not.toContain('segredo-vazado');
  });
});
