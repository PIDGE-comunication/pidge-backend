import { Serie, Turno } from '@prisma/client';

const NUMERO_DA_SERIE: Record<Serie, string> = {
  PRIMEIRO: '1',
  SEGUNDO: '2',
  TERCEIRO: '3',
};

const LETRA_DO_TURNO: Record<Turno, string> = {
  MANHA: 'M',
  TARDE: 'T',
  NOITE: 'N',
  INTEGRAL: 'I',
};

/**
 * O código de turma que a escola usa: sigla do curso, número da série e
 * inicial do turno — `DS1M`, `ADM2T`.
 */
export function codigoDaTurma(sigla: string, serie: Serie, turno: Turno): string {
  return `${sigla}${NUMERO_DA_SERIE[serie]}${LETRA_DO_TURNO[turno]}`;
}
