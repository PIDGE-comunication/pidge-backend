import { Serie, Turno } from '@prisma/client';

import {
  minutosSobrepostos,
  segmentosEmComum,
  seSobrepoem,
} from './sobreposicao';

const as = (hora: string): Date => new Date(`2026-09-14T${hora}:00.000Z`);

const evento = (inicio: string, fim: string) => ({
  inicioEvento: as(inicio),
  fimEvento: as(fim),
});

const SEM_EVENTO = { inicioEvento: null, fimEvento: null };

describe('sobreposição de horário (§6.2)', () => {
  it.each([
    ['um dentro do outro', evento('13:00', '17:00'), evento('14:00', '15:00'), 60],
    ['cruzam no fim', evento('13:00', '15:00'), evento('14:00', '16:00'), 60],
    ['iguais', evento('14:00', '16:00'), evento('14:00', '16:00'), 120],
    ['um minuto em comum', evento('14:00', '15:01'), evento('15:00', '16:00'), 1],
  ])('%s: sobrepõem', (_caso, a, b, minutos) => {
    expect(seSobrepoem(a, b)).toBe(true);
    expect(seSobrepoem(b, a)).toBe(true);
    expect(minutosSobrepostos(a, b)).toBe(minutos);
    expect(minutosSobrepostos(b, a)).toBe(minutos);
  });

  it.each([
    ['um termina quando o outro começa', evento('14:00', '15:00'), evento('15:00', '16:00')],
    ['separados', evento('08:00', '09:00'), evento('14:00', '15:00')],
    ['um sem evento', evento('14:00', '15:00'), SEM_EVENTO],
    ['os dois sem evento', SEM_EVENTO, SEM_EVENTO],
  ])('%s: não sobrepõem', (_caso, a, b) => {
    expect(seSobrepoem(a, b)).toBe(false);
    expect(seSobrepoem(b, a)).toBe(false);
    expect(minutosSobrepostos(a, b)).toBe(0);
  });

  it('sobreposição de segundos conta como 1 minuto, nunca como zero', () => {
    const a = { inicioEvento: as('14:00'), fimEvento: new Date('2026-09-14T15:00:05.000Z') };
    const b = evento('15:00', '16:00');

    expect(seSobrepoem(a, b)).toBe(true);
    expect(minutosSobrepostos(a, b)).toBe(1);
  });
});

describe('segmentosEmComum (§2.2)', () => {
  const seg = (
    cursoId: string | null,
    serie: Serie | null,
    turno: Turno | null,
  ) => ({ cursoId, serie, turno });

  it('fica com a dimensão mais específica de cada lado', () => {
    expect(
      segmentosEmComum(
        [seg(null, Serie.TERCEIRO, null)],
        [seg('ds', null, Turno.TARDE)],
      ),
    ).toEqual([seg('ds', Serie.TERCEIRO, Turno.TARDE)]);
  });

  it('escola inteira com qualquer coisa dá a qualquer coisa', () => {
    expect(
      segmentosEmComum(
        [seg(null, null, null)],
        [seg('ds', Serie.PRIMEIRO, Turno.MANHA)],
      ),
    ).toEqual([seg('ds', Serie.PRIMEIRO, Turno.MANHA)]);
  });

  it('duas escolas inteiras dão a escola inteira', () => {
    expect(
      segmentosEmComum([seg(null, null, null)], [seg(null, null, null)]),
    ).toEqual([seg(null, null, null)]);
  });

  it('valores diferentes na mesma dimensão não têm nada em comum', () => {
    expect(
      segmentosEmComum(
        [seg('ds', Serie.TERCEIRO, Turno.TARDE)],
        [seg('ds', Serie.TERCEIRO, Turno.MANHA)],
      ),
    ).toEqual([]);
  });

  it('considera todos os pares e não repete o mesmo recorte', () => {
    expect(
      segmentosEmComum(
        [seg('ds', Serie.PRIMEIRO, null), seg('adm', Serie.PRIMEIRO, null)],
        [seg(null, Serie.PRIMEIRO, null), seg('ds', null, null)],
      ),
    ).toEqual([seg('ds', Serie.PRIMEIRO, null), seg('adm', Serie.PRIMEIRO, null)]);
  });
});
