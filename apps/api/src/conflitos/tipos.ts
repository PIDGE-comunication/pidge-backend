import {
  NivelObrig,
  Serie,
  StatusComunicado,
  StatusConflito,
  Turno,
} from '@prisma/client';

import { SegmentoDaResposta } from '../comunicados/tipos';

/** Recorte de público que os dois comunicados disputam. */
export class SegmentoEmComum {
  cursoId!: string | null;
  /** Nome do curso, ou "Todos" quando o recorte não filtra por curso (§6.2). */
  curso!: string;
  serie!: Serie | null;
  turno!: Turno | null;
}

/**
 * Um choque ainda não registrado: item de `detalhes.conflitos` no
 * `409 CONFLITO_DE_AGENDA` (§6.2) e da resposta do dry-run (§5.4).
 */
export class ConflitoPotencial {
  /** O comunicado já publicado que ocupa o horário. */
  comunicadoId!: string;
  titulo!: string;
  autor!: { id: string; nome: string };
  inicioEvento!: Date;
  fimEvento!: Date;
  minutosSobrepostos!: number;
  alunosAfetados!: number;
  segmentosEmComum!: SegmentoEmComum[];
}

/** Resposta de `POST /comunicados/verificar-conflitos`. */
export class ResultadoDaVerificacao {
  conflitos!: ConflitoPotencial[];
}

export class ComunicadoEmConflito {
  id!: string;
  titulo!: string;
  nivel!: NivelObrig;
  status!: StatusComunicado;
  inicioEvento!: Date | null;
  fimEvento!: Date | null;
  local!: string | null;
  autor!: { id: string; nome: string };
  segmentos!: SegmentoDaResposta[];
}

/** Conflito registrado, com os dois comunicados lado a lado (§5.7). */
export class ConflitoDaResposta {
  id!: string;
  status!: StatusConflito;
  alunosAfetados!: number;
  /** Pelos horários de hoje: zero se os dois já não se sobrepõem. */
  minutosSobrepostos!: number;
  detectadoEm!: Date;
  resolvidoEm!: Date | null;
  resolvidoPor!: { id: string; nome: string } | null;
  observacao!: string | null;
  /** O que já estava publicado. */
  comunicadoA!: ComunicadoEmConflito;
  /** O que foi publicado, ou editado, por cima. */
  comunicadoB!: ComunicadoEmConflito;
}

/** Resposta de `GET /conflitos/contagem`. */
export class ContagemDeConflitos {
  pendentes!: number;
}
