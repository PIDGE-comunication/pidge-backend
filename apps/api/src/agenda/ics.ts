/**
 * iCalendar (RFC 5545) montado à mão — decisão da §5.8.1: o `VEVENT` desta rota
 * tem seis campos e não paga uma dependência.
 *
 * O que o formato cobra e está tratado aqui: CRLF em toda linha, datas em UTC
 * no formato `YYYYMMDDTHHMMSSZ`, escape de `\`, `;`, `,` e quebra de linha nos
 * campos de texto, e dobra das linhas com mais de 75 octetos.
 */

export interface EventoDoIcs {
  /** Precisa ser estável entre chamadas, ou o calendário duplica o evento. */
  uid: string;
  inicio: Date;
  fim: Date;
  titulo: string;
  local: string | null;
}

const CRLF = '\r\n';
const OCTETOS_POR_LINHA = 75;

/** `2026-09-14T16:00:00.000Z` → `20260914T160000Z`. */
export function dataDoIcs(data: Date): string {
  return data.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

/** Escape de valor do tipo TEXT (RFC 5545, §3.3.11). */
export function escaparTexto(texto: string): string {
  return texto
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/**
 * Dobra a linha em pedaços de até 75 octetos (RFC 5545, §3.1). A continuação
 * começa com um espaço, que conta no limite. Corta por caractere, nunca no meio
 * de uma sequência UTF-8.
 */
export function dobrarLinha(linha: string): string {
  const pedacos: string[] = [];
  let atual = '';
  let octetos = 0;

  for (const caractere of linha) {
    const tamanho = Buffer.byteLength(caractere, 'utf8');

    if (octetos + tamanho > OCTETOS_POR_LINHA) {
      pedacos.push(atual);
      atual = ' ';
      octetos = 1;
    }

    atual += caractere;
    octetos += tamanho;
  }

  pedacos.push(atual);
  return pedacos.join(CRLF);
}

export function montarIcs(eventos: EventoDoIcs[], geradoEm: Date): string {
  const linhas = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Pidge//Agenda do aluno//PT-BR',
  ];

  for (const evento of eventos) {
    linhas.push(
      'BEGIN:VEVENT',
      `UID:${evento.uid}`,
      `DTSTAMP:${dataDoIcs(geradoEm)}`,
      `DTSTART:${dataDoIcs(evento.inicio)}`,
      `DTEND:${dataDoIcs(evento.fim)}`,
      `SUMMARY:${escaparTexto(evento.titulo)}`,
    );

    if (evento.local !== null && evento.local.length > 0) {
      linhas.push(`LOCATION:${escaparTexto(evento.local)}`);
    }

    linhas.push('END:VEVENT');
  }

  linhas.push('END:VCALENDAR');

  // A última linha também termina em CRLF.
  return linhas.map(dobrarLinha).join(CRLF) + CRLF;
}
