import { EventoDoCalendario, montarCalendario } from './icalendar';

const GERADO_EM = new Date('2026-09-01T12:00:00.000Z');

function evento(extra: Partial<EventoDoCalendario> = {}): EventoDoCalendario {
  return {
    uid: 'uuid-item@pidge',
    inicio: new Date('2026-09-14T16:00:00.000Z'),
    fim: new Date('2026-09-14T20:00:00.000Z'),
    titulo: 'Simulado ENEM',
    local: 'Auditório',
    ...extra,
  };
}

describe('montarCalendario', () => {
  it('monta o VEVENT com os seis campos da §5.8.1, em UTC', () => {
    expect(montarCalendario([evento()], GERADO_EM)).toBe(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Pidge//Agenda do aluno//PT-BR',
        'BEGIN:VEVENT',
        'UID:uuid-item@pidge',
        'DTSTAMP:20260901T120000Z',
        'DTSTART:20260914T160000Z',
        'DTEND:20260914T200000Z',
        'SUMMARY:Simulado ENEM',
        'LOCATION:Auditório',
        'END:VEVENT',
        'END:VCALENDAR',
        '',
      ].join('\r\n'),
    );
  });

  it('termina toda linha em CRLF, sem LF solto', () => {
    const calendario = montarCalendario([evento(), evento()], GERADO_EM);

    expect(calendario.endsWith('\r\n')).toBe(true);
    expect(calendario.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });

  it('escapa barra, vírgula, ponto-e-vírgula e quebra de linha', () => {
    const calendario = montarCalendario(
      [
        evento({
          titulo: 'Reunião; pais, mestres\ne alunos',
          local: 'Bloco A\\B, sala 2',
        }),
      ],
      GERADO_EM,
    );

    expect(calendario).toContain(
      'SUMMARY:Reunião\\; pais\\, mestres\\ne alunos\r\n',
    );
    expect(calendario).toContain('LOCATION:Bloco A\\\\B\\, sala 2\r\n');
  });

  it('omite LOCATION quando o comunicado não tem local', () => {
    expect(montarCalendario([evento({ local: null })], GERADO_EM)).not.toContain(
      'LOCATION',
    );
  });

  it('dobra linha longa em até 75 octetos, sem partir caractere acentuado', () => {
    const titulo = 'Apresentação '.repeat(12).trim();
    const linhas = montarCalendario([evento({ titulo })], GERADO_EM).split(
      '\r\n',
    );

    for (const linha of linhas) {
      expect(Buffer.byteLength(linha, 'utf8')).toBeLessThanOrEqual(75);
    }

    // Desdobrar (tirar CRLF + espaço) devolve o título inteiro.
    const inicio = linhas.findIndex((linha) => linha.startsWith('SUMMARY:'));
    const fim = linhas.findIndex((linha) => linha.startsWith('LOCATION:'));
    const desdobrado = linhas
      .slice(inicio, fim)
      .map((linha, indice) => (indice === 0 ? linha : linha.slice(1)))
      .join('');

    expect(fim - inicio).toBeGreaterThan(1);
    expect(desdobrado).toBe(`SUMMARY:${titulo}`);
  });

  it('agenda vazia ainda é um calendário válido', () => {
    expect(montarCalendario([], GERADO_EM)).toBe(
      'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Pidge//Agenda do aluno//PT-BR\r\nEND:VCALENDAR\r\n',
    );
  });
});
