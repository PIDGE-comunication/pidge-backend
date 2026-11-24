import { NivelObrig, StatusItemAgenda } from '@prisma/client';

import type { FiltrosDeParticipantesDto } from './dto/participantes.dto';
import type {
  ContagemDeEngajamento,
  Participante,
  QuebraPorTurma,
  StatusDeParticipante,
  TurmaDoParticipante,
} from './tipos';

/** O pedaço de `ItemAgenda` que o relatório lê. */
export interface RegistroDoAluno {
  status: StatusItemAgenda;
  marcadoEm: Date | null;
  lidoEm: Date | null;
  dispensadoEm: Date | null;
  justificativa: string | null;
}

/**
 * O status derivado do nível (§5.9.1). `item` nulo é aluno do público que não
 * tem linha — o normal em `INFORMATIVO` e `OPCIONAL` nunca abertos.
 */
export function statusDoParticipante(
  nivel: NivelObrig,
  item: RegistroDoAluno | null,
): StatusDeParticipante | null {
  // A dispensa é o registro de um ato do aluno e sobrevive à troca de nível.
  if (item?.status === StatusItemAgenda.DISPENSADO) {
    return 'DISPENSADO';
  }

  switch (nivel) {
    case NivelObrig.OBRIGATORIO:
      // Aluno do público sem item só acontece em conta reativada antes do
      // ressincronismo; o obrigatório vale para ele do mesmo jeito.
      return 'CONFIRMADO';
    case NivelObrig.OPCIONAL:
      return item?.marcadoEm != null ? 'CONFIRMADO' : 'NAO_MARCADO';
    case NivelObrig.INFORMATIVO:
      return null;
  }
}

/**
 * O aluno fez alguma coisa com o comunicado? É o que faz quem saiu do público
 * continuar no relatório (§5.9.1). Item automático intocado não conta: é só o
 * fan-out, não o aluno.
 */
export function temInteracao(item: RegistroDoAluno): boolean {
  return (
    item.lidoEm !== null ||
    item.marcadoEm !== null ||
    item.status === StatusItemAgenda.DISPENSADO
  );
}

/** Sem acento e sem caixa, para a busca por nome. */
function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

export function filtrarParticipantes(
  participantes: Participante[],
  filtros: FiltrosDeParticipantesDto,
): Participante[] {
  const busca =
    filtros.busca !== undefined && filtros.busca.length > 0
      ? normalizar(filtros.busca)
      : null;

  return participantes.filter((p) => {
    if (filtros.status !== undefined && p.status !== filtros.status) {
      return false;
    }

    if (filtros.lido !== undefined && (p.lidoEm !== null) !== filtros.lido) {
      return false;
    }

    if (filtros.cursoId !== undefined && p.turma?.cursoId !== filtros.cursoId) {
      return false;
    }

    if (filtros.serie !== undefined && p.turma?.serie !== filtros.serie) {
      return false;
    }

    if (filtros.turno !== undefined && p.turma?.turno !== filtros.turno) {
      return false;
    }

    if (busca !== null) {
      const noNome = normalizar(p.aluno.nome).includes(busca);
      const naMatricula = (p.aluno.matricula ?? '').toLowerCase().includes(busca);
      if (!noNome && !naMatricula) {
        return false;
      }
    }

    return true;
  });
}

const ORDEM_DO_STATUS: Record<StatusDeParticipante, number> = {
  CONFIRMADO: 0,
  DISPENSADO: 1,
  NAO_MARCADO: 2,
};

const porNome = (a: Participante, b: Participante): number =>
  a.aluno.nome.localeCompare(b.aluno.nome, 'pt-BR', { sensitivity: 'base' }) ||
  (a.aluno.matricula ?? '').localeCompare(b.aluno.matricula ?? '');

/**
 * Compara dois valores que podem faltar. O que falta vai sempre para o fim,
 * qualquer que seja a direção — "quem não leu" no topo de uma lista por data
 * de leitura só atrapalha.
 */
function compararComNulos<T>(
  a: T | null,
  b: T | null,
  comparar: (x: T, y: T) => number,
  direcao: 1 | -1,
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return comparar(a, b) * direcao;
}

export function ordenarParticipantes(
  participantes: Participante[],
  filtros: Pick<FiltrosDeParticipantesDto, 'ordenarPor' | 'ordem'>,
): Participante[] {
  const direcao = filtros.ordem === 'desc' ? -1 : 1;

  const principal = (a: Participante, b: Participante): number => {
    switch (filtros.ordenarPor) {
      case 'nome':
        return porNome(a, b) * direcao;
      case 'turma':
        return compararComNulos(
          a.turma?.codigo ?? null,
          b.turma?.codigo ?? null,
          (x, y) => x.localeCompare(y, 'pt-BR'),
          direcao,
        );
      case 'status':
        return compararComNulos(
          a.status,
          b.status,
          (x, y) => ORDEM_DO_STATUS[x] - ORDEM_DO_STATUS[y],
          direcao,
        );
      case 'lidoEm':
        return compararComNulos(
          a.lidoEm,
          b.lidoEm,
          (x, y) => x.getTime() - y.getTime(),
          direcao,
        );
    }
  };

  // Desempate sempre pelo nome, em ordem alfabética: a lista fica estável
  // entre uma página e outra.
  return [...participantes].sort((a, b) => principal(a, b) || porNome(a, b));
}

/** Os números de um grupo de participantes. Quem saiu do público não conta. */
export function contarEngajamento(
  participantes: Participante[],
): ContagemDeEngajamento {
  const publico = participantes.filter((p) => p.noPublicoAtual);
  const contar = (status: StatusDeParticipante): number =>
    publico.filter((p) => p.status === status).length;

  const alcance = publico.length;
  const lidos = publico.filter((p) => p.lidoEm !== null).length;

  return {
    alcance,
    confirmados: contar('CONFIRMADO'),
    dispensados: contar('DISPENSADO'),
    naoMarcados: contar('NAO_MARCADO'),
    lidos,
    taxaLeitura:
      alcance === 0 ? 0 : Math.round((lidos / alcance) * 10_000) / 10_000,
  };
}

/** A mesma conta, turma a turma, em ordem de código (`ADM1M`, `DS1M`…). */
export function quebrarPorTurma(participantes: Participante[]): QuebraPorTurma[] {
  const grupos = new Map<
    string,
    { turma: TurmaDoParticipante; membros: Participante[] }
  >();

  for (const participante of participantes) {
    const { turma } = participante;
    if (!participante.noPublicoAtual || turma === null) {
      continue;
    }

    const grupo = grupos.get(turma.codigo) ?? { turma, membros: [] };
    grupo.membros.push(participante);
    grupos.set(turma.codigo, grupo);
  }

  return [...grupos.values()]
    .map(({ turma, membros }) => ({ turma, ...contarEngajamento(membros) }))
    .sort((a, b) => a.turma.codigo.localeCompare(b.turma.codigo, 'pt-BR'));
}
