import {
  NivelObrig,
  Serie,
  StatusComunicado,
  Turno,
} from '@prisma/client';

export class AutorResumido {
  id!: string;
  nome!: string;
  /** Nulo é possível no schema, mas autor de comunicado é sempre da gestão. */
  email!: string | null;
}

export class SegmentoDaResposta {
  id!: string;
  cursoId!: string | null;
  curso!: { id: string; nome: string; sigla: string } | null;
  serie!: Serie | null;
  turno!: Turno | null;
}

export class AnexoDaResposta {
  id!: string;
  url!: string;
  nomeArquivo!: string;
  mimeType!: string;
  tamanhoBytes!: number;
  ordem!: number;
}

class ComunicadoBase {
  id!: string;
  titulo!: string;
  nivel!: NivelObrig;
  status!: StatusComunicado;
  anoLetivo!: number;
  inicioExibicao!: Date;
  fimExibicao!: Date;
  inicioEvento!: Date | null;
  fimEvento!: Date | null;
  local!: string | null;
  publicadoEm!: Date | null;
  criadoEm!: Date;
  atualizadoEm!: Date;
  autor!: AutorResumido;
}

/** Item de `GET /comunicados`: sem o corpo, que pode ser longo. */
export class ComunicadoResumido extends ComunicadoBase {
  segmentos!: SegmentoDaResposta[];
  totalDeAnexos!: number;
}

/** `GET /comunicados/:id`. */
export class ComunicadoDetalhado extends ComunicadoBase {
  corpo!: string;
  segmentos!: SegmentoDaResposta[];
  anexos!: AnexoDaResposta[];
}

export class QuebraPorCurso {
  cursoId!: string;
  nome!: string;
  sigla!: string;
  totalAlunos!: number;
}

/** Resposta de `POST /segmentos/previa` (§5.3). */
export class AlcanceDaSegmentacao {
  totalAlunos!: number;
  quebraPorCurso!: QuebraPorCurso[];
  anoLetivo!: number;
}
