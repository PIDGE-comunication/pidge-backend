import type { Segmento } from '../comunicados/segmentacao.service';

/** Janela do evento. É a única que entra em detecção de conflito (§2.1). */
export interface JanelaDoEvento {
  inicioEvento: Date | null;
  fimEvento: Date | null;
}

const MINUTO = 60_000;

/**
 * A regra de horário da §6.2: `a.inicio < b.fim AND b.inicio < a.fim`.
 *
 * As desigualdades são estritas de propósito: evento que termina às 15h não
 * conflita com outro que começa às 15h. Sem evento, não há o que sobrepor.
 */
export function seSobrepoem(a: JanelaDoEvento, b: JanelaDoEvento): boolean {
  return minutosSobrepostos(a, b) > 0;
}

/**
 * Tamanho do trecho em comum, em minutos. Zero quando não há sobreposição.
 *
 * Arredonda para cima: sobreposição de segundos conta como 1 minuto, para que
 * "zero" queira dizer sempre, e só, "não se sobrepõem".
 */
export function minutosSobrepostos(a: JanelaDoEvento, b: JanelaDoEvento): number {
  if (
    a.inicioEvento === null ||
    a.fimEvento === null ||
    b.inicioEvento === null ||
    b.fimEvento === null
  ) {
    return 0;
  }

  const inicio = Math.max(a.inicioEvento.getTime(), b.inicioEvento.getTime());
  const fim = Math.min(a.fimEvento.getTime(), b.fimEvento.getTime());

  return fim > inicio ? Math.ceil((fim - inicio) / MINUTO) : 0;
}

function dimensaoEmComum<T>(a: T | null, b: T | null): T | null | undefined {
  if (a === null) return b;
  if (b === null || a === b) return a;
  return undefined;
}

/**
 * O recorte que dois públicos têm em comum (§2.2): para cada par de segmentos
 * compatível, a tripla mais específica dos dois lados. `(null, TERCEIRO, null)`
 * com `(DS, null, TARDE)` dá `(DS, TERCEIRO, TARDE)`.
 *
 * Sem repetição: dois pares que chegam ao mesmo recorte contam uma vez.
 */
export function segmentosEmComum(a: Segmento[], b: Segmento[]): Segmento[] {
  const vistos = new Set<string>();
  const emComum: Segmento[] = [];

  for (const umDeA of a) {
    for (const umDeB of b) {
      const cursoId = dimensaoEmComum(umDeA.cursoId, umDeB.cursoId);
      const serie = dimensaoEmComum(umDeA.serie, umDeB.serie);
      const turno = dimensaoEmComum(umDeA.turno, umDeB.turno);

      if (cursoId === undefined || serie === undefined || turno === undefined) {
        continue;
      }

      const chave = `${cursoId ?? '*'}|${serie ?? '*'}|${turno ?? '*'}`;

      if (!vistos.has(chave)) {
        vistos.add(chave);
        emComum.push({ cursoId, serie, turno });
      }
    }
  }

  return emComum;
}
