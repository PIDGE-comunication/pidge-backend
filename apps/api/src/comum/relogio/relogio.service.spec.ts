import { RelogioService } from './relogio.service';

describe('RelogioService', () => {
  const relogio = new RelogioService();

  it('agora() devolve um Date', () => {
    expect(relogio.agora()).toBeInstanceOf(Date);
  });
});
