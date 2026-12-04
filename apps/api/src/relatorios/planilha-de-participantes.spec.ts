import ExcelJS from 'exceljs';

import {
  celulaSegura,
  COLUNAS_DA_EXPORTACAO,
  dataParaPlanilha,
  gerarCsv,
  gerarXlsx,
  linhasDaExportacao,
  nomeDoArquivo,
} from './planilha-de-participantes';
import type { Participante } from './tipos';

const DISPENSADO: Participante = {
  aluno: { id: 'a', nome: 'Ana Júlia', matricula: '00260001', ativo: true },
  turma: {
    codigo: 'DS3T',
    cursoId: 'c',
    curso: { id: 'c', nome: 'Desenvolvimento de Sistemas', sigla: 'DS' },
    serie: 'TERCEIRO',
    turno: 'TARDE',
  },
  status: 'DISPENSADO',
  justificativa: 'Consulta médica; levo atestado.',
  dispensadoEm: new Date('2026-09-14T16:30:00Z'),
  marcadoEm: null,
  lidoEm: new Date('2026-09-14T13:05:00Z'),
  noPublicoAtual: false,
};

describe('dataParaPlanilha', () => {
  it('formata no fuso da escola, sem vírgula', () => {
    expect(dataParaPlanilha(new Date('2026-09-14T16:00:00Z'))).toBe('14/09/2026 13:00');
  });

  it('data nula vira célula vazia', () => {
    expect(dataParaPlanilha(null)).toBe('');
  });
});

describe('linhasDaExportacao', () => {
  it('uma linha por participante, na ordem das colunas', () => {
    expect(linhasDaExportacao([DISPENSADO])).toEqual([
      [
        '00260001',
        'Ana Júlia',
        'DS3T',
        'Dispensado',
        '14/09/2026 10:05',
        '',
        '14/09/2026 13:30',
        'Consulta médica; levo atestado.',
        'Não',
        'Sim',
      ],
    ]);
  });
});

describe('celulaSegura (injeção de fórmula)', () => {
  it.each(['=HYPERLINK("http://x")', '+1', '-1', '@SOMA(A1)', '\tx', '\rx'])(
    'neutraliza %j',
    (valor) => {
      expect(celulaSegura(valor)).toBe(`'${valor}`);
    },
  );

  it('não mexe em texto comum', () => {
    expect(celulaSegura('Consulta médica')).toBe('Consulta médica');
    expect(celulaSegura('')).toBe('');
  });
});

describe('gerarCsv', () => {
  const texto = (buffer: Buffer) => buffer.toString('utf8');

  it('começa com BOM, usa ; e CRLF', () => {
    const csv = texto(gerarCsv([['1', 'Ana']]));

    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain(`${COLUNAS_DA_EXPORTACAO.join(';')}\r\n1;Ana\r\n`);
  });

  it('põe aspas em campo com ; aspas ou quebra de linha', () => {
    const csv = texto(gerarCsv([['a;b', 'diz "oi"', 'linha\num']]));

    expect(csv).toContain('"a;b";"diz ""oi""";"linha\num"');
  });

  it('neutraliza fórmula no CSV', () => {
    const csv = texto(gerarCsv([['=1+1']]));

    expect(csv).toContain("\r\n'=1+1\r\n");
  });
});

describe('gerarXlsx', () => {
  it('gera uma aba com cabeçalho e as linhas como texto', async () => {
    const conteudo = await gerarXlsx(linhasDaExportacao([DISPENSADO]));

    const pasta = new ExcelJS.Workbook();
    type BufferDoExcelJs = Parameters<typeof pasta.xlsx.load>[0];
    await pasta.xlsx.load(conteudo as unknown as BufferDoExcelJs);
    const aba = pasta.getWorksheet('Participantes');

    expect(aba?.getRow(1).getCell(1).value).toBe('Matrícula');
    // Zero à esquerda preservado: matrícula é texto, não número.
    expect(aba?.getRow(2).getCell(1).value).toBe('00260001');
    expect(aba?.getRow(2).getCell(8).value).toBe('Consulta médica; levo atestado.');
  });
});

describe('nomeDoArquivo', () => {
  it('tira acento, espaço e pontuação', () => {
    expect(nomeDoArquivo('Simulado ENEM — 3º ano!', 'xlsx')).toBe(
      'participantes-simulado-enem-3o-ano.xlsx',
    );
  });

  it('título só de símbolos ainda dá um nome', () => {
    expect(nomeDoArquivo('!!!', 'csv')).toBe('participantes.csv');
  });
});
