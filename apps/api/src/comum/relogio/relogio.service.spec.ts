import { RelogioService } from './relogio.service';

describe('RelogioService', () => {
  const relogio = new RelogioService();

  it('formata em ISO 8601 com o deslocamento de São Paulo', () => {
    const instante = new Date('2026-08-16T13:00:00.000Z');

    expect(relogio.emIso(instante)).toBe('2026-08-16T10:00:00-03:00');
  });

  it('descarta milissegundos', () => {
    const instante = new Date('2026-08-16T13:00:00.987Z');

    expect(relogio.emIso(instante)).toBe('2026-08-16T10:00:00-03:00');
  });

  it('atravessa a virada do dia em UTC sem errar a data local', () => {
    // 01:30 UTC do dia 17 ainda é 22:30 do dia 16 em São Paulo.
    const instante = new Date('2026-08-17T01:30:00.000Z');

    expect(relogio.emIso(instante)).toBe('2026-08-16T22:30:00-03:00');
  });

  it('usa o instante atual quando nada é passado', () => {
    expect(relogio.emIso()).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/,
    );
  });

  it('agora() devolve um Date', () => {
    expect(relogio.agora()).toBeInstanceOf(Date);
  });
});
