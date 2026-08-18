import { Papel, Serie, Turno } from '@prisma/client';

import { SegmentacaoService, Segmento } from './segmentacao.service';
import { AnosLetivosService } from '../anos-letivos/anos-letivos.service';
import { PrismaService } from '../comum/prisma/prisma.service';

const DS = 'uuid-ds';
const ADM = 'uuid-adm';

const servico = new SegmentacaoService(
  {} as PrismaService,
  {} as AnosLetivosService,
);

const seg = (
  cursoId: string | null,
  serie: Serie | null,
  turno: Turno | null,
): Segmento => ({ cursoId, serie, turno });

/** Os quatro exemplos escritos na seção 2.2 da especificação. */
const ESCOLA_INTEIRA = seg(null, null, null);
const TERCEIRO_TARDE = seg(null, Serie.TERCEIRO, Turno.TARDE);
const DS_SEGUNDO_MANHA = seg(DS, Serie.SEGUNDO, Turno.MANHA);

describe('SegmentacaoService.seIntersectam', () => {
  it('escola inteira cruza com qualquer coisa', () => {
    for (const outro of [ESCOLA_INTEIRA, TERCEIRO_TARDE, DS_SEGUNDO_MANHA]) {
      expect(servico.seIntersectam(ESCOLA_INTEIRA, outro)).toBe(true);
      expect(servico.seIntersectam(outro, ESCOLA_INTEIRA)).toBe(true);
    }
  });

  it('é simétrico', () => {
    expect(servico.seIntersectam(TERCEIRO_TARDE, DS_SEGUNDO_MANHA)).toBe(
      servico.seIntersectam(DS_SEGUNDO_MANHA, TERCEIRO_TARDE),
    );
  });

  it('valores iguais cruzam', () => {
    expect(
      servico.seIntersectam(DS_SEGUNDO_MANHA, seg(DS, Serie.SEGUNDO, Turno.MANHA)),
    ).toBe(true);
  });

  it('basta uma dimensão divergente para não cruzar', () => {
    expect(
      servico.seIntersectam(DS_SEGUNDO_MANHA, seg(ADM, Serie.SEGUNDO, Turno.MANHA)),
    ).toBe(false);
    expect(
      servico.seIntersectam(DS_SEGUNDO_MANHA, seg(DS, Serie.TERCEIRO, Turno.MANHA)),
    ).toBe(false);
    expect(
      servico.seIntersectam(DS_SEGUNDO_MANHA, seg(DS, Serie.SEGUNDO, Turno.TARDE)),
    ).toBe(false);
  });

  it('null de um lado basta para a dimensão casar', () => {
    // "todo o 3º ano" cruza com "DS do 3º ano da manhã".
    expect(
      servico.seIntersectam(
        seg(null, Serie.TERCEIRO, null),
        seg(DS, Serie.TERCEIRO, Turno.MANHA),
      ),
    ).toBe(true);
  });

  it('3º da tarde não cruza com 3º da manhã', () => {
    expect(
      servico.seIntersectam(
        seg(null, Serie.TERCEIRO, Turno.TARDE),
        seg(null, Serie.TERCEIRO, Turno.MANHA),
      ),
    ).toBe(false);
  });
});

describe('SegmentacaoService.publicosSeCruzam', () => {
  it('basta um par compatível entre as duas listas', () => {
    const a = [seg(DS, Serie.PRIMEIRO, null), seg(ADM, Serie.PRIMEIRO, null)];
    const b = [seg(ADM, null, Turno.TARDE)];

    expect(servico.publicosSeCruzam(a, b)).toBe(true);
  });

  it('falso quando nenhum par casa', () => {
    const a = [seg(DS, Serie.PRIMEIRO, null)];
    const b = [seg(ADM, Serie.TERCEIRO, null)];

    expect(servico.publicosSeCruzam(a, b)).toBe(false);
  });

  it('lista vazia não cruza com nada', () => {
    expect(servico.publicosSeCruzam([], [ESCOLA_INTEIRA])).toBe(false);
  });
});

describe('SegmentacaoService.segmentosQueAlcancam', () => {
  it('casa com segmento da dimensão certa e com o segmento "todos"', () => {
    const filtro = servico.segmentosQueAlcancam(
      seg(DS, Serie.PRIMEIRO, Turno.MANHA),
    );

    expect(filtro).toEqual({
      some: {
        AND: [
          { OR: [{ cursoId: null }, { cursoId: DS }] },
          { OR: [{ serie: null }, { serie: Serie.PRIMEIRO }] },
          { OR: [{ turno: null }, { turno: Turno.MANHA }] },
        ],
      },
    });
  });
});

describe('SegmentacaoService.filtroDeMatriculas', () => {
  it('amarra o ano letivo e exige aluno ativo', () => {
    const filtro = servico.filtroDeMatriculas([ESCOLA_INTEIRA], 2026);

    expect(filtro.anoLetivo).toBe(2026);
    expect(filtro.usuario).toEqual({
      papel: Papel.ALUNO,
      ativo: true,
      deletadoEm: null,
    });
  });

  it('escola inteira remove a restrição de segmento em vez de mandar OR vazio', () => {
    // `OR: [{}]` faria o Prisma não casar com nada, zerando justamente o caso
    // mais comum. A ausência de `OR` é o que significa "todos".
    const filtro = servico.filtroDeMatriculas([ESCOLA_INTEIRA], 2026);

    expect(filtro.OR).toBeUndefined();
    expect(Object.keys(filtro).sort()).toEqual(['anoLetivo', 'usuario']);
  });

  it('escola inteira junto de outros segmentos também dispensa o OR', () => {
    const filtro = servico.filtroDeMatriculas(
      [DS_SEGUNDO_MANHA, ESCOLA_INTEIRA],
      2026,
    );

    expect(filtro.OR).toBeUndefined();
  });

  it('dimensão nula simplesmente não entra no filtro', () => {
    const filtro = servico.filtroDeMatriculas(
      [seg(null, Serie.TERCEIRO, Turno.TARDE)],
      2026,
    );

    expect(filtro.OR).toEqual([{ serie: Serie.TERCEIRO, turno: Turno.TARDE }]);
  });

  it('vira um OR por segmento', () => {
    const filtro = servico.filtroDeMatriculas(
      [seg(DS, Serie.PRIMEIRO, null), seg(ADM, Serie.PRIMEIRO, null)],
      2026,
    );

    expect(filtro.OR).toEqual([
      { cursoId: DS, serie: Serie.PRIMEIRO },
      { cursoId: ADM, serie: Serie.PRIMEIRO },
    ]);
  });
});
