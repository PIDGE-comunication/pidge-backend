import ExcelJS from 'exceljs';

import { FUSO_DA_ESCOLA } from '../comum/relogio/relogio.service';
import type { Participante, StatusDeParticipante } from './tipos';

/** As colunas da exportação, na ordem em que saem. */
export const COLUNAS_DA_EXPORTACAO = [
  'Matrícula',
  'Nome',
  'Turma',
  'Status',
  'Lido em',
  'Marcado em',
  'Dispensado em',
  'Justificativa',
  'No público atual',
  'Conta ativa',
] as const;

const ROTULO_DO_STATUS: Record<StatusDeParticipante, string> = {
  CONFIRMADO: 'Confirmado',
  DISPENSADO: 'Dispensado',
  NAO_MARCADO: 'Não marcado',
};

const FORMATO_DE_DATA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO_DA_ESCOLA,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** `14/09/2026 13:00`, no fuso da escola: planilha é lida por gente. */
export function dataParaPlanilha(data: Date | null): string {
  return data === null ? '' : FORMATO_DE_DATA.format(data).replace(', ', ' ');
}

/** Uma linha de texto por participante, já no formato das colunas. */
export function linhasDaExportacao(participantes: Participante[]): string[][] {
  return participantes.map((p) => [
    p.aluno.matricula ?? '',
    p.aluno.nome,
    p.turma?.codigo ?? '',
    p.status === null ? '' : ROTULO_DO_STATUS[p.status],
    dataParaPlanilha(p.lidoEm),
    dataParaPlanilha(p.marcadoEm),
    dataParaPlanilha(p.dispensadoEm),
    p.justificativa ?? '',
    p.noPublicoAtual ? 'Sim' : 'Não',
    p.aluno.ativo ? 'Sim' : 'Não',
  ]);
}

/**
 * Neutraliza injeção de fórmula (CSV injection). A justificativa é texto livre
 * do aluno: uma célula que começa com `=`, `+`, `-`, `@`, tab ou CR é
 * executada como fórmula pelo Excel. O apóstrofo na frente faz a planilha
 * tratá-la como texto. Recomendação da OWASP.
 */
export function celulaSegura(valor: string): string {
  return /^[=+\-@\t\r]/.test(valor) ? `'${valor}` : valor;
}

/** Aspas só quando precisa: separador, aspas ou quebra de linha. */
function campoCsv(valor: string): string {
  const seguro = celulaSegura(valor);
  return /[;"\r\n]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
}

/**
 * CSV no formato que o Excel em português abre direto: separador `;` (a
 * vírgula é o separador decimal no Brasil), UTF-8 com BOM (sem ele os acentos
 * quebram) e CRLF.
 */
export function gerarCsv(linhas: string[][]): Buffer {
  const texto = [[...COLUNAS_DA_EXPORTACAO], ...linhas]
    .map((linha) => linha.map(campoCsv).join(';'))
    .join('\r\n');

  return Buffer.from(`﻿${texto}\r\n`, 'utf8');
}

/**
 * XLSX com cabeçalho em negrito, congelado e com filtro. Toda célula é texto
 * (matrícula com zero à esquerda não vira número), então não há fórmula
 * possível — mas o valor passa por `celulaSegura` igual, para o arquivo se
 * comportar do mesmo jeito se alguém o salvar como CSV depois.
 */
export async function gerarXlsx(linhas: string[][]): Promise<Buffer> {
  const pasta = new ExcelJS.Workbook();
  pasta.creator = 'Pidge';

  const aba = pasta.addWorksheet('Participantes', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  aba.columns = COLUNAS_DA_EXPORTACAO.map((titulo) => ({
    header: titulo,
    width: titulo === 'Justificativa' ? 60 : titulo === 'Nome' ? 36 : 16,
  }));
  aba.getRow(1).font = { bold: true };
  aba.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: COLUNAS_DA_EXPORTACAO.length },
  };

  for (const linha of linhas) {
    aba.addRow(linha.map(celulaSegura));
  }

  const conteudo = await pasta.xlsx.writeBuffer();
  // O exceljs tipa o retorno com uma interface própria de Buffer, que não é o
  // do Node (ver PlanilhaService). Em runtime é um Buffer de verdade.
  return Buffer.from(conteudo as unknown as ArrayBuffer);
}

/** Nome de arquivo sem acento nem espaço: `participantes-simulado-enem.xlsx`. */
export function nomeDoArquivo(titulo: string, extensao: string): string {
  // NFKD, e não NFD: também desmonta `º` e `ª` em `o` e `a`.
  const base = titulo
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');

  return `participantes${base.length > 0 ? `-${base}` : ''}.${extensao}`;
}
