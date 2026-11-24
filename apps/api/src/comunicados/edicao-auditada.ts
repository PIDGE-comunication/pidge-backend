import { NivelObrig, Prisma } from '@prisma/client';

import type { Segmento } from './segmentacao.service';

/** O estado de um comunicado que interessa ao log de uma edição (§5.11.1). */
export interface EstadoDoComunicado {
  titulo: string;
  corpo: string;
  nivel: NivelObrig;
  inicioExibicao: Date;
  fimExibicao: Date;
  inicioEvento: Date | null;
  fimEvento: Date | null;
  local: string | null;
  segmentos: Segmento[];
  anexosIds: string[];
}

type ValorDoLog = Prisma.InputJsonValue | null;

const CAMPOS_SIMPLES = ['titulo', 'nivel', 'local'] as const;
const CAMPOS_DE_DATA = [
  'inicioExibicao',
  'fimExibicao',
  'inicioEvento',
  'fimEvento',
] as const;

function data(valor: Date | null): string | null {
  return valor === null ? null : valor.toISOString();
}

/** Segmentos em ordem estável, para que a mesma lista em outra ordem não conte como mudança. */
function segmentosNormalizados(segmentos: Segmento[]): Prisma.InputJsonObject[] {
  return segmentos
    .map((s) => ({ cursoId: s.cursoId, serie: s.serie, turno: s.turno }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

/**
 * O que uma edição mudou, para o `COMUNICADO_EDITADO` (decidido em
 * 24/11/2026). Só os campos que mudaram entram, com o valor de antes e o de
 * depois. Do corpo, só `corpoAlterado: true`: texto longo não vai para o log.
 *
 * `null` quando nada mudou — não se grava log de edição vazia.
 */
export function diferencasDaEdicao(
  antes: EstadoDoComunicado,
  depois: EstadoDoComunicado,
): { antes: Prisma.InputJsonObject; depois: Prisma.InputJsonObject } | null {
  const de: Record<string, ValorDoLog> = {};
  const para: Record<string, ValorDoLog> = {};

  for (const campo of CAMPOS_SIMPLES) {
    if (antes[campo] !== depois[campo]) {
      de[campo] = antes[campo];
      para[campo] = depois[campo];
    }
  }

  for (const campo of CAMPOS_DE_DATA) {
    if (data(antes[campo]) !== data(depois[campo])) {
      de[campo] = data(antes[campo]);
      para[campo] = data(depois[campo]);
    }
  }

  const segmentosAntes = segmentosNormalizados(antes.segmentos);
  const segmentosDepois = segmentosNormalizados(depois.segmentos);
  if (JSON.stringify(segmentosAntes) !== JSON.stringify(segmentosDepois)) {
    de.segmentos = segmentosAntes;
    para.segmentos = segmentosDepois;
  }

  const anexosAntes = [...antes.anexosIds].sort();
  const anexosDepois = [...depois.anexosIds].sort();
  if (JSON.stringify(anexosAntes) !== JSON.stringify(anexosDepois)) {
    de.anexosIds = anexosAntes;
    para.anexosIds = anexosDepois;
  }

  if (antes.corpo !== depois.corpo) {
    para.corpoAlterado = true;
  }

  return Object.keys(para).length === 0 ? null : { antes: de, depois: para };
}

/**
 * A edição mexeu no que o aluno precisa saber para comparecer — data,
 * horário ou local do evento? É o gatilho do `EVENTO_ALTERADO` (§5.10.1).
 */
export function eventoMudou(
  antes: Pick<EstadoDoComunicado, 'inicioEvento' | 'fimEvento' | 'local'>,
  depois: Pick<EstadoDoComunicado, 'inicioEvento' | 'fimEvento' | 'local'>,
): boolean {
  return (
    data(antes.inicioEvento) !== data(depois.inicioEvento) ||
    data(antes.fimEvento) !== data(depois.fimEvento) ||
    antes.local !== depois.local
  );
}
