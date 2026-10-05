import { conferirHashDeSenha, gerarHashDeSenha } from './hash-de-senha';

describe('hash de senha', () => {
  it('gera hash argon2id no formato PHC, com os parâmetros padrão', async () => {
    const hash = await gerarHashDeSenha('Pidge@2026');

    expect(hash).toMatch(
      /^\$argon2id\$v=19\$m=65536,t=3,p=4\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/,
    );
  });

  it('confere a senha certa e recusa a errada', async () => {
    const hash = await gerarHashDeSenha('Pidge@2026');

    await expect(conferirHashDeSenha(hash, 'Pidge@2026')).resolves.toBe(true);
    await expect(conferirHashDeSenha(hash, 'pidge@2026')).resolves.toBe(false);
  });

  it('usa um sal novo a cada hash', async () => {
    const [um, outro] = await Promise.all([
      gerarHashDeSenha('Pidge@2026'),
      gerarHashDeSenha('Pidge@2026'),
    ]);

    expect(um).not.toBe(outro);
  });

  // Vetor da implementação de referência do Argon2 (phc-winner-argon2, test.c).
  // É o que garante que hashes gravados pelo pacote `argon2` continuam valendo.
  it('confere um hash gerado pela implementação de referência', async () => {
    const hash =
      '$argon2id$v=19$m=65536,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc';

    await expect(conferirHashDeSenha(hash, 'password')).resolves.toBe(true);
    await expect(conferirHashDeSenha(hash, 'Password')).resolves.toBe(false);
  });

  it.each([
    ['vazio', ''],
    ['texto solto', 'nao-e-um-hash'],
    ['outro algoritmo', '$2b$10$abcdefghijklmnopqrstuv'],
    ['versão desconhecida', '$argon2id$v=16$m=65536,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1a'],
  ])('devolve false para hash fora do formato: %s', async (_caso, hash) => {
    await expect(conferirHashDeSenha(hash, 'password')).resolves.toBe(false);
  });
});
