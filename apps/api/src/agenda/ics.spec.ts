import { dataDoIcs, dobrarLinha, escaparTexto, montarIcs } from './ics';

const GERADO_EM = new Date('2026-09-01T12:00:00.000Z');

const SIMULADO = {
  uid: 'uuid-comunicado@pidge',
  inicio: new Date('2026-09-14T16:00:00.000Z'),
  fim: new Date('2026-09-14T20:00:00.000Z'),
  titulo: 'Simulado ENEM',
  local: 'Bloco C',
};

describe('dataDoIcs', () => {
  it('formata em UTC como YYYYMMDDTHHMMSSZ, sem milissegundos', () => {
    expect(dataDoIcs(new Date('2026-09-14T16:00:00.987Z'))).toBe(
      '20260914T160000Z',
    );
  });

  it('converte para UTC o que chegou com deslocamento', () => {
    // 13h em São Paulo são 16h UTC.
    expect(dataDoIcs(new Date('2026-09-14T13:00:00-03:00'))).toBe(
      '20260914T160000Z',
    );
  });
});

describe('escaparTexto', () => {
  it('escapa vírgula e ponto-e-vírgula', () => {
    expect(escaparTexto('Bloco C, salas 12; 13')).toBe(
      'Bloco C\\, salas 12\\; 13',
    );
  });

  it('troca quebra de linha, de qualquer sistema, por \\n literal', () => {
    expect(escaparTexto('a\nb\r\nc\rd')).toBe('a\\nb\\nc\\nd');
  });

  it('escapa a barra invertida antes de tudo, sem escapar duas vezes', () => {
    expect(escaparTexto('a\\b,c')).toBe('a\\\\b\\,c');
  });
});

describe('dobrarLinha', () => {
  it('não mexe em linha de até 75 octetos', () => {
    const linha = 'x'.repeat(75);
    expect(dobrarLinha(linha)).toBe(linha);
  });

  it('dobra com CRLF + espaço, e nenhum pedaço passa de 75 octetos', () => {
    const dobrada = dobrarLinha(`SUMMARY:${'ção '.repeat(60)}`);
    const pedacos = dobrada.split('\r\n');

    expect(pedacos.length).toBeGreaterThan(1);
    for (const pedaco of pedacos) {
      expect(Buffer.byteLength(pedaco, 'utf8')).toBeLessThanOrEqual(75);
    }
    for (const continuacao of pedacos.slice(1)) {
      expect(continuacao.startsWith(' ')).toBe(true);
    }
  });

  it('desdobrar devolve a linha original, sem partir caractere acentuado', () => {
    const original = `SUMMARY:${'ã'.repeat(100)}`;
    expect(dobrarLinha(original).replace(/\r\n /g, '')).toBe(original);
  });
});

describe('montarIcs', () => {
  it('termina toda linha em CRLF, e não deixa LF solto', () => {
    const ics = montarIcs([SIMULADO], GERADO_EM);

    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });

  it('monta o VEVENT com os seis campos da §5.8.1', () => {
    const ics = montarIcs([SIMULADO], GERADO_EM);

    expect(ics.split('\r\n')).toEqual([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Pidge//Agenda do aluno//PT-BR',
      'BEGIN:VEVENT',
      'UID:uuid-comunicado@pidge',
      'DTSTAMP:20260901T120000Z',
      'DTSTART:20260914T160000Z',
      'DTEND:20260914T200000Z',
      'SUMMARY:Simulado ENEM',
      'LOCATION:Bloco C',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ]);
  });

  it('omite LOCATION quando o comunicado não tem local', () => {
    const ics = montarIcs([{ ...SIMULADO, local: null }], GERADO_EM);

    expect(ics).not.toContain('LOCATION');
  });

  it('escapa SUMMARY e LOCATION', () => {
    const ics = montarIcs(
      [{ ...SIMULADO, titulo: 'Prova; 2ª chamada', local: 'Bloco C, sala 1' }],
      GERADO_EM,
    );

    expect(ics).toContain('SUMMARY:Prova\\; 2ª chamada\r\n');
    expect(ics).toContain('LOCATION:Bloco C\\, sala 1\r\n');
  });

  it('sem eventos, ainda é um calendário válido', () => {
    expect(montarIcs([], GERADO_EM)).toBe(
      'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n' +
        'PRODID:-//Pidge//Agenda do aluno//PT-BR\r\nEND:VCALENDAR\r\n',
    );
  });
});
