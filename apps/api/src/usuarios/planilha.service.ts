import { Injectable } from '@nestjs/common';
import { parse } from 'csv-parse/sync';
import ExcelJS from 'exceljs';

/** Uma linha da planilha, com os cabeçalhos já normalizados. */
export type LinhaBruta = Record<string, string>;

export class PlanilhaInvalida extends Error {}

const EXTENSOES_XLSX = ['.xlsx', '.xlsm'];
const EXTENSOES_CSV = ['.csv', '.txt'];

/**
 * Normaliza o cabeçalho para o import não quebrar por acento, maiúscula ou
 * espaço: "Ano Letivo", "ano_letivo" e "ANOLETIVO" viram todos `anoletivo`.
 */
export function normalizarCabecalho(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Lê CSV ou XLSX e devolve as linhas como texto, sem interpretar nada. */
@Injectable()
export class PlanilhaService {
  async ler(nomeDoArquivo: string, conteudo: Buffer): Promise<LinhaBruta[]> {
    const extensao = this.extensaoDe(nomeDoArquivo);

    if (EXTENSOES_XLSX.includes(extensao)) {
      return this.lerXlsx(conteudo);
    }

    if (EXTENSOES_CSV.includes(extensao)) {
      return this.lerCsv(conteudo);
    }

    throw new PlanilhaInvalida(
      `Formato não suportado: "${extensao}". Envie .csv ou .xlsx.`,
    );
  }

  private lerCsv(conteudo: Buffer): LinhaBruta[] {
    try {
      return parse(conteudo, {
        bom: true,
        columns: (cabecalhos: string[]) => cabecalhos.map(normalizarCabecalho),
        skip_empty_lines: true,
        trim: true,
        relax_column_count: true,
      }) as LinhaBruta[];
    } catch (erro: unknown) {
      const motivo = erro instanceof Error ? erro.message : String(erro);
      throw new PlanilhaInvalida(`Não foi possível ler o CSV: ${motivo}`);
    }
  }

  private async lerXlsx(conteudo: Buffer): Promise<LinhaBruta[]> {
    const planilha = new ExcelJS.Workbook();

    try {
      // O exceljs declara `interface Buffer extends ArrayBuffer {}` no escopo
      // global, que faz merge com o Buffer do Node e produz um tipo que nenhum
      // Buffer real satisfaz. Em runtime ele aceita o Buffer do Node sem
      // problema; o cast só reconcilia as duas declarações.
      type BufferDoExcelJs = Parameters<typeof planilha.xlsx.load>[0];
      await planilha.xlsx.load(conteudo as unknown as BufferDoExcelJs);
    } catch (erro: unknown) {
      const motivo = erro instanceof Error ? erro.message : String(erro);
      throw new PlanilhaInvalida(`Não foi possível ler o XLSX: ${motivo}`);
    }

    const aba = planilha.worksheets[0];

    if (aba === undefined) {
      throw new PlanilhaInvalida('A planilha não tem nenhuma aba.');
    }

    const cabecalhos = this.celulasDaLinha(aba.getRow(1)).map(
      normalizarCabecalho,
    );

    if (cabecalhos.length === 0) {
      throw new PlanilhaInvalida('A primeira linha precisa ser o cabeçalho.');
    }

    const linhas: LinhaBruta[] = [];

    for (let numero = 2; numero <= aba.rowCount; numero += 1) {
      const celulas = this.celulasDaLinha(aba.getRow(numero));

      if (celulas.every((celula) => celula.length === 0)) {
        continue;
      }

      const linha: LinhaBruta = {};
      cabecalhos.forEach((cabecalho, indice) => {
        linha[cabecalho] = celulas[indice] ?? '';
      });
      linhas.push(linha);
    }

    return linhas;
  }

  private celulasDaLinha(linha: ExcelJS.Row): string[] {
    const valores: string[] = [];

    // `cellCount` conta a última coluna preenchida; índice do ExcelJS é 1-based.
    for (let coluna = 1; coluna <= linha.cellCount; coluna += 1) {
      valores.push(this.texto(linha.getCell(coluna).value));
    }

    return valores;
  }

  private texto(valor: ExcelJS.CellValue): string {
    if (valor === null || valor === undefined) {
      return '';
    }

    if (typeof valor === 'object') {
      // Célula com fórmula, hyperlink ou rich text.
      if ('result' in valor) return this.texto(valor.result as ExcelJS.CellValue);
      if ('text' in valor) return String(valor.text).trim();
      if (valor instanceof Date) return valor.toISOString();
      return '';
    }

    return String(valor).trim();
  }

  private extensaoDe(nome: string): string {
    const ponto = nome.lastIndexOf('.');
    return ponto === -1 ? '' : nome.slice(ponto).toLowerCase();
  }
}
