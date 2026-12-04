import ExcelJS from 'exceljs';

import {
  normalizarCabecalho,
  PlanilhaInvalida,
  PlanilhaService,
} from './planilha.service';

const servico = new PlanilhaService();

function csv(texto: string): Buffer {
  return Buffer.from(texto, 'utf8');
}

async function xlsx(linhas: unknown[][]): Promise<Buffer> {
  const planilha = new ExcelJS.Workbook();
  const aba = planilha.addWorksheet('alunos');
  linhas.forEach((linha) => aba.addRow(linha));

  const buffer = await planilha.xlsx.writeBuffer();
  return Buffer.from(buffer as ArrayBuffer);
}

describe('normalizarCabecalho', () => {
  it('achata acento, caixa e separador', () => {
    expect(normalizarCabecalho('Ano Letivo')).toBe('anoletivo');
    expect(normalizarCabecalho('ano_letivo')).toBe('anoletivo');
    expect(normalizarCabecalho('ANOLETIVO')).toBe('anoletivo');
    expect(normalizarCabecalho('  Matrícula ')).toBe('matricula');
    expect(normalizarCabecalho('E-mail')).toBe('email');
  });
});

describe('PlanilhaService — CSV', () => {
  it('lê um arquivo simples', async () => {
    const linhas = await servico.ler(
      'alunos.csv',
      csv('nome,email\nAna Silva,ana@escola.exemplo'),
    );

    expect(linhas).toEqual([{ nome: 'Ana Silva', email: 'ana@escola.exemplo' }]);
  });

  it('respeita vírgula dentro de campo entre aspas', async () => {
    const linhas = await servico.ler(
      'alunos.csv',
      csv('nome,email\n"Silva, Ana Maria",ana@escola.exemplo'),
    );

    expect(linhas[0].nome).toBe('Silva, Ana Maria');
  });

  it('ignora o BOM que o Excel escreve', async () => {
    const linhas = await servico.ler(
      'alunos.csv',
      csv('﻿nome,email\nAna,ana@escola.exemplo'),
    );

    expect(linhas[0].nome).toBe('Ana');
  });

  it('normaliza o cabeçalho com acento', async () => {
    const linhas = await servico.ler(
      'alunos.csv',
      csv('Nome,Matrícula,Ano Letivo\nAna,20260001,2026'),
    );

    expect(linhas[0]).toEqual({
      nome: 'Ana',
      matricula: '20260001',
      anoletivo: '2026',
    });
  });

  it('pula linhas em branco', async () => {
    const linhas = await servico.ler(
      'alunos.csv',
      csv('nome,email\nAna,ana@escola.exemplo\n\n\nBruno,bruno@escola.exemplo'),
    );

    expect(linhas).toHaveLength(2);
  });

  it('recusa extensão não suportada', async () => {
    await expect(servico.ler('alunos.pdf', csv('x'))).rejects.toBeInstanceOf(
      PlanilhaInvalida,
    );
  });
});

describe('PlanilhaService — XLSX', () => {
  it('lê a primeira aba usando a linha 1 como cabeçalho', async () => {
    const arquivo = await xlsx([
      ['nome', 'email', 'Ano Letivo'],
      ['Ana Silva', 'ana@escola.exemplo', 2026],
      ['Bruno Souza', 'bruno@escola.exemplo', 2026],
    ]);

    const linhas = await servico.ler('alunos.xlsx', arquivo);

    expect(linhas).toEqual([
      {
        nome: 'Ana Silva',
        email: 'ana@escola.exemplo',
        anoletivo: '2026',
      },
      {
        nome: 'Bruno Souza',
        email: 'bruno@escola.exemplo',
        anoletivo: '2026',
      },
    ]);
  });

  it('converte número de matrícula em texto, sem notação científica', async () => {
    const arquivo = await xlsx([
      ['nome', 'matricula'],
      ['Ana', 20261001],
    ]);

    const linhas = await servico.ler('alunos.xlsx', arquivo);

    expect(linhas[0].matricula).toBe('20261001');
  });

  it('pula linha inteiramente vazia', async () => {
    const arquivo = await xlsx([
      ['nome', 'email'],
      ['Ana', 'ana@escola.exemplo'],
      ['', ''],
      ['Bruno', 'bruno@escola.exemplo'],
    ]);

    const linhas = await servico.ler('alunos.xlsx', arquivo);

    expect(linhas).toHaveLength(2);
  });

  it('recusa arquivo corrompido', async () => {
    await expect(
      servico.ler('alunos.xlsx', Buffer.from('isto não é um xlsx')),
    ).rejects.toBeInstanceOf(PlanilhaInvalida);
  });
});
