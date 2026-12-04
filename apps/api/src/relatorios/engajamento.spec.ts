// Os DTOs usam decorators do class-transformer, que leem metadados.
import 'reflect-metadata';

import { NivelObrig, Serie, StatusItemAgenda, Turno } from '@prisma/client';

import {
  contarEngajamento,
  filtrarParticipantes,
  ordenarParticipantes,
  quebrarPorTurma,
  RegistroDoAluno,
  statusDoParticipante,
  temInteracao,
} from './engajamento';
import { FiltrosDeParticipantesDto } from './dto/participantes.dto';
import type { Participante, TurmaDoParticipante } from './tipos';
import { codigoDaTurma } from './turma';

const ONTEM = new Date('2026-09-13T12:00:00Z');
const HOJE = new Date('2026-09-14T12:00:00Z');

function item(parcial: Partial<RegistroDoAluno> = {}): RegistroDoAluno {
  return {
    status: StatusItemAgenda.CONFIRMADO,
    marcadoEm: null,
    lidoEm: null,
    dispensadoEm: null,
    justificativa: null,
    ...parcial,
  };
}

function turma(sigla: string, serie: Serie, turno: Turno): TurmaDoParticipante {
  return {
    codigo: codigoDaTurma(sigla, serie, turno),
    cursoId: `curso-${sigla}`,
    curso: { id: `curso-${sigla}`, nome: sigla, sigla },
    serie,
    turno,
  };
}

const DS3T = turma('DS', Serie.TERCEIRO, Turno.TARDE);
const ADM1M = turma('ADM', Serie.PRIMEIRO, Turno.MANHA);

function participante(parcial: Partial<Participante> & { nome: string }): Participante {
  const { nome, ...resto } = parcial;
  return {
    aluno: { id: nome, nome, matricula: null, ativo: true },
    turma: DS3T,
    status: 'CONFIRMADO',
    justificativa: null,
    dispensadoEm: null,
    marcadoEm: null,
    lidoEm: null,
    noPublicoAtual: true,
    ...resto,
  };
}

function filtros(parcial: Partial<FiltrosDeParticipantesDto> = {}): FiltrosDeParticipantesDto {
  return Object.assign(new FiltrosDeParticipantesDto(), parcial);
}

describe('codigoDaTurma', () => {
  it.each([
    ['DS', Serie.PRIMEIRO, Turno.MANHA, 'DS1M'],
    ['ADM', Serie.SEGUNDO, Turno.TARDE, 'ADM2T'],
    ['ENF', Serie.TERCEIRO, Turno.NOITE, 'ENF3N'],
    ['DS', Serie.TERCEIRO, Turno.INTEGRAL, 'DS3I'],
  ])('%s + %s + %s = %s', (sigla, serie, turno, esperado) => {
    expect(codigoDaTurma(sigla, serie, turno)).toBe(esperado);
  });
});

describe('statusDoParticipante (§5.9.1)', () => {
  it('OBRIGATORIO é CONFIRMADO, com ou sem item', () => {
    expect(statusDoParticipante(NivelObrig.OBRIGATORIO, item())).toBe('CONFIRMADO');
    expect(statusDoParticipante(NivelObrig.OBRIGATORIO, null)).toBe('CONFIRMADO');
  });

  it('OBRIGATORIO dispensado é DISPENSADO', () => {
    const dispensado = item({ status: StatusItemAgenda.DISPENSADO });
    expect(statusDoParticipante(NivelObrig.OBRIGATORIO, dispensado)).toBe('DISPENSADO');
  });

  it('OPCIONAL só é CONFIRMADO se o aluno marcou', () => {
    expect(statusDoParticipante(NivelObrig.OPCIONAL, item({ marcadoEm: HOJE }))).toBe(
      'CONFIRMADO',
    );
    expect(statusDoParticipante(NivelObrig.OPCIONAL, null)).toBe('NAO_MARCADO');
  });

  it('leitura pura de OPCIONAL não vira CONFIRMADO (o bug do status cru)', () => {
    // POST /leitura cria item CONFIRMADO sem marcadoEm (§5.8.1).
    const soLeu = item({ lidoEm: HOJE });
    expect(statusDoParticipante(NivelObrig.OPCIONAL, soLeu)).toBe('NAO_MARCADO');
  });

  it('INFORMATIVO não tem status', () => {
    expect(statusDoParticipante(NivelObrig.INFORMATIVO, item({ lidoEm: HOJE }))).toBeNull();
    expect(statusDoParticipante(NivelObrig.INFORMATIVO, null)).toBeNull();
  });

  it('dispensa sobrevive à troca de nível', () => {
    const dispensado = item({ status: StatusItemAgenda.DISPENSADO });
    expect(statusDoParticipante(NivelObrig.OPCIONAL, dispensado)).toBe('DISPENSADO');
    expect(statusDoParticipante(NivelObrig.INFORMATIVO, dispensado)).toBe('DISPENSADO');
  });
});

describe('temInteracao', () => {
  it('item automático intocado não é interação', () => {
    expect(temInteracao(item())).toBe(false);
  });

  it.each([
    ['leitura', item({ lidoEm: HOJE })],
    ['marcação', item({ marcadoEm: HOJE })],
    ['dispensa', item({ status: StatusItemAgenda.DISPENSADO })],
  ])('%s é interação', (_, registro) => {
    expect(temInteracao(registro)).toBe(true);
  });
});

describe('filtrarParticipantes', () => {
  const ana = participante({ nome: 'Ana Júlia', lidoEm: HOJE });
  const bruno = participante({
    nome: 'Bruno',
    status: 'DISPENSADO',
    turma: ADM1M,
  });
  const caio = participante({ nome: 'Caio' });
  caio.aluno.matricula = '20260042';
  const todos = [ana, bruno, caio];

  it('sem filtro devolve todos', () => {
    expect(filtrarParticipantes(todos, filtros())).toHaveLength(3);
  });

  it('filtra por status', () => {
    expect(filtrarParticipantes(todos, filtros({ status: 'DISPENSADO' }))).toEqual([bruno]);
  });

  it('filtra por leitura nos dois sentidos', () => {
    expect(filtrarParticipantes(todos, filtros({ lido: true }))).toEqual([ana]);
    expect(filtrarParticipantes(todos, filtros({ lido: false }))).toEqual([bruno, caio]);
  });

  it('filtra pela turma do aluno', () => {
    expect(filtrarParticipantes(todos, filtros({ serie: Serie.PRIMEIRO }))).toEqual([bruno]);
    expect(filtrarParticipantes(todos, filtros({ turno: Turno.TARDE }))).toEqual([ana, caio]);
    expect(filtrarParticipantes(todos, filtros({ cursoId: 'curso-ADM' }))).toEqual([bruno]);
  });

  it('busca ignora acento e caixa, e acha pela matrícula', () => {
    expect(filtrarParticipantes(todos, filtros({ busca: 'JULIA' }))).toEqual([ana]);
    expect(filtrarParticipantes(todos, filtros({ busca: '0260042' }))).toEqual([caio]);
  });

  it('aluno sem turma não casa com filtro de turma', () => {
    const semTurma = participante({ nome: 'Davi', turma: null });
    expect(filtrarParticipantes([semTurma], filtros({ serie: Serie.TERCEIRO }))).toEqual([]);
  });
});

describe('ordenarParticipantes', () => {
  const ze = participante({ nome: 'Zé', lidoEm: ONTEM, status: 'DISPENSADO' });
  const ana = participante({ nome: 'Ana', turma: ADM1M });
  const bia = participante({ nome: 'Bia', lidoEm: HOJE, status: null });

  const nomes = (lista: Participante[]) => lista.map((p) => p.aluno.nome);

  it('por nome, ascendente por padrão', () => {
    expect(nomes(ordenarParticipantes([ze, bia, ana], filtros()))).toEqual(['Ana', 'Bia', 'Zé']);
  });

  it('por nome, descendente', () => {
    expect(nomes(ordenarParticipantes([ana, ze, bia], filtros({ ordem: 'desc' })))).toEqual([
      'Zé',
      'Bia',
      'Ana',
    ]);
  });

  it('por turma, com desempate pelo nome', () => {
    expect(nomes(ordenarParticipantes([ze, bia, ana], filtros({ ordenarPor: 'turma' })))).toEqual(
      ['Ana', 'Bia', 'Zé'],
    );
  });

  it('por leitura, com quem não leu sempre no fim', () => {
    expect(
      nomes(ordenarParticipantes([ana, bia, ze], filtros({ ordenarPor: 'lidoEm' }))),
    ).toEqual(['Zé', 'Bia', 'Ana']);
    expect(
      nomes(ordenarParticipantes([ana, ze, bia], filtros({ ordenarPor: 'lidoEm', ordem: 'desc' }))),
    ).toEqual(['Bia', 'Zé', 'Ana']);
  });

  it('por status, com status nulo no fim', () => {
    expect(
      nomes(ordenarParticipantes([bia, ze, ana], filtros({ ordenarPor: 'status' }))),
    ).toEqual(['Ana', 'Zé', 'Bia']);
  });

  it('não altera a lista recebida', () => {
    const lista = [ze, ana];
    ordenarParticipantes(lista, filtros());
    expect(nomes(lista)).toEqual(['Zé', 'Ana']);
  });
});

describe('contarEngajamento', () => {
  it('conta só o público atual', () => {
    const contagem = contarEngajamento([
      participante({ nome: 'A', lidoEm: HOJE }),
      participante({ nome: 'B', status: 'DISPENSADO' }),
      participante({ nome: 'C', status: 'NAO_MARCADO' }),
      participante({ nome: 'Saiu', status: 'DISPENSADO', lidoEm: HOJE, noPublicoAtual: false }),
    ]);

    expect(contagem).toEqual({
      alcance: 3,
      confirmados: 1,
      dispensados: 1,
      naoMarcados: 1,
      lidos: 1,
      taxaLeitura: 0.3333,
    });
  });

  it('sem alcance, a taxa é zero e não NaN', () => {
    expect(contarEngajamento([]).taxaLeitura).toBe(0);
  });
});

describe('quebrarPorTurma', () => {
  it('agrupa por código de turma, em ordem, sem quem saiu do público', () => {
    const quebra = quebrarPorTurma([
      participante({ nome: 'A', lidoEm: HOJE }),
      participante({ nome: 'B' }),
      participante({ nome: 'C', turma: ADM1M }),
      participante({ nome: 'Saiu', turma: ADM1M, noPublicoAtual: false }),
    ]);

    expect(quebra.map((q) => [q.turma.codigo, q.alcance, q.lidos])).toEqual([
      ['ADM1M', 1, 0],
      ['DS3T', 2, 1],
    ]);
    expect(quebra[1].taxaLeitura).toBe(0.5);
  });
});
