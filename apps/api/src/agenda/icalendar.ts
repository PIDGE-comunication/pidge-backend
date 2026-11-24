/**
 * Feed iCalendar montado à mão (§5.8.1), sem biblioteca.
 *
 * O que a RFC 5545 cobra e é fácil de errar: toda linha termina em CRLF, datas
 * vão em UTC no formato `YYYYMMDDTHHMMSSZ`, texto livre escapa `\`, `;`, `,` e
 * quebra de linha, e linha com mais de 75 octetos é dobrada.
 */

const CRLF = '\r\n';
const LIMITE_DE_OCTETOS = 75;

export interface EventoDoCalendario {
  /** Estável entre chamadas: se mudar, o calendário do aluno duplica o evento. */
  uid: string;
  inicio: Date;
  fim: Date | null;
  titulo: string;
  local: string | null;
  /**
   * Evento cancelado (comunicado arquivado antes de acontecer, §5.8.3). Sai
   * com `STATUS:CANCELLED` e `SEQUENCE:1`, que é como a RFC 5545 diz ao
   * calendário do aluno para tirar o evento — sumir do feed nem sempre basta.
   */
  cancelado?: boolean;
}

/** `2026-09-14T16:00:00.000Z` → `20260914T160000Z`. */
function emUtc(data: Date): string {
  return data.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function escapar(texto: string): string {
  return texto
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/**
 * Dobra a linha em pedaços de até 75 octetos; a continuação começa com um
 * espaço. Conta octetos, não caracteres, e nunca parte um caractere ao meio —
 * título em português tem acento, e acento ocupa dois octetos em UTF-8.
 */
function dobrar(linha: string): string {
  const pedacos: string[] = [];
  let atual = '';
  let octetos = 0;

  for (const caractere of linha) {
    const tamanho = Buffer.byteLength(caractere, 'utf8');

    if (octetos + tamanho > LIMITE_DE_OCTETOS) {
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

/** `geradoEm` vira o `DTSTAMP` de todos os eventos. */
export function montarCalendario(
  eventos: EventoDoCalendario[],
  geradoEm: Date,
): string {
  const linhas = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Pidge//Agenda do aluno//PT-BR',
  ];

  for (const evento of eventos) {
    linhas.push(
      'BEGIN:VEVENT',
      `UID:${evento.uid}`,
      `DTSTAMP:${emUtc(geradoEm)}`,
      `DTSTART:${emUtc(evento.inicio)}`,
    );

    if (evento.fim !== null) {
      linhas.push(`DTEND:${emUtc(evento.fim)}`);
    }

    linhas.push(`SUMMARY:${escapar(evento.titulo)}`);

    if (evento.local !== null) {
      linhas.push(`LOCATION:${escapar(evento.local)}`);
    }

    if (evento.cancelado === true) {
      linhas.push('STATUS:CANCELLED', 'SEQUENCE:1');
    }

    linhas.push('END:VEVENT');
  }

  linhas.push('END:VCALENDAR');

  return linhas.map(dobrar).join(CRLF) + CRLF;
}
