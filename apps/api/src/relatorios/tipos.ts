import { NivelObrig, Serie, StatusComunicado, Turno } from '@prisma/client';

/**
 * O status de um aluno num comunicado, **derivado** do nível (§5.9.1).
 *
 * Não é o `ItemAgenda.status` cru: a leitura pura de um `OPCIONAL` cria item
 * `CONFIRMADO` sem o aluno ter marcado nada, e quem nunca abriu um
 * `INFORMATIVO` nem tem item. A regra:
 *
 * | Nível         | Status possíveis              |
 * |---------------|-------------------------------|
 * | `OBRIGATORIO` | `CONFIRMADO`, `DISPENSADO`    |
 * | `OPCIONAL`    | `CONFIRMADO` (marcou), `NAO_MARCADO` |
 * | `INFORMATIVO` | `null` — só a leitura conta   |
 *
 * Um item `DISPENSADO` é sempre `DISPENSADO`, qualquer que seja o nível de
 * hoje: é o registro do que o aluno fez quando o comunicado era obrigatório.
 */
export const STATUS_DE_PARTICIPANTE = [
  'CONFIRMADO',
  'DISPENSADO',
  'NAO_MARCADO',
] as const;

export type StatusDeParticipante = (typeof STATUS_DE_PARTICIPANTE)[number];

export class TurmaDoParticipante {
  /** `DS1M`, `ADM2T`. */
  codigo!: string;
  cursoId!: string;
  curso!: { id: string; nome: string; sigla: string };
  serie!: Serie;
  turno!: Turno;
}

/** Item de `GET /comunicados/:id/participantes` (§5.9). */
export class Participante {
  aluno!: {
    id: string;
    nome: string;
    matricula: string | null;
    /** `false` também para conta excluída: a exclusão desativa. */
    ativo: boolean;
  };
  /** Matrícula do aluno no ano letivo do comunicado. */
  turma!: TurmaDoParticipante | null;
  status!: StatusDeParticipante | null;
  /** Só quando `status = DISPENSADO`. Dado sensível: só autor e SA leem. */
  justificativa!: string | null;
  dispensadoEm!: Date | null;
  marcadoEm!: Date | null;
  lidoEm!: Date | null;
  /**
   * `false` para quem deixou registro (leitura, marcação ou dispensa) e saiu do
   * público depois — transferido, desativado ou excluído. Não entra nas
   * métricas (§5.9.1).
   */
  noPublicoAtual!: boolean;
}

/** Os números de engajamento, do comunicado inteiro ou de uma turma. */
export class ContagemDeEngajamento {
  /** Alunos do público atual. */
  alcance!: number;
  confirmados!: number;
  dispensados!: number;
  /** Só faz sentido em `OPCIONAL`; nos outros níveis é zero. */
  naoMarcados!: number;
  lidos!: number;
  /** `lidos / alcance`, de 0 a 1, com quatro casas. Zero se não há alcance. */
  taxaLeitura!: number;
}

export class QuebraPorTurma extends ContagemDeEngajamento {
  turma!: TurmaDoParticipante;
}

/** `GET /comunicados/:id/metricas` (§5.9). */
export class MetricasDoComunicado extends ContagemDeEngajamento {
  comunicadoId!: string;
  nivel!: NivelObrig;
  status!: StatusComunicado;
  quebraPorTurma!: QuebraPorTurma[];
}

/** O arquivo de `GET /comunicados/:id/participantes/exportar`. */
export interface ArquivoExportado {
  nomeArquivo: string;
  mimeType: string;
  conteudo: Buffer;
}
