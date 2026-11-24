import { Injectable } from '@nestjs/common';

/** O fuso da borda. Exportado para quem formata data para gente ler (planilhas). */
export const FUSO_DA_ESCOLA = 'America/Sao_Paulo';

/**
 * Fonte única de "agora".
 *
 * Existe para que nenhuma regra de negócio chame `new Date()` direto e para que
 * datas possam ser congeladas em teste. Persistência é sempre em UTC; a conversão
 * para `America/Sao_Paulo` acontece só na borda, que é o que `emIso` faz.
 */
@Injectable()
export class RelogioService {
  /** Instante atual, em UTC. */
  agora(): Date {
    return new Date();
  }

  /**
   * ISO 8601 com o deslocamento de `America/Sao_Paulo`,
   * no formato da seção 4 da especificação: `2026-08-16T10:00:00-03:00`.
   *
   * O deslocamento é calculado pelo fuso, não fixado em -03:00 — o Brasil já
   * teve horário de verão e pode voltar a ter.
   */
  emIso(data: Date = this.agora()): string {
    const partes = this.partesNoFuso(data);
    const deslocamento = this.deslocamentoEmMinutos(data, partes);

    const sinal = deslocamento >= 0 ? '+' : '-';
    const absoluto = Math.abs(deslocamento);
    const horas = this.doisDigitos(Math.floor(absoluto / 60));
    const minutos = this.doisDigitos(absoluto % 60);

    return (
      `${partes.year}-${partes.month}-${partes.day}` +
      `T${partes.hour}:${partes.minute}:${partes.second}` +
      `${sinal}${horas}:${minutos}`
    );
  }

  private partesNoFuso(data: Date): Record<string, string> {
    const formatador = new Intl.DateTimeFormat('en-CA', {
      timeZone: FUSO_DA_ESCOLA,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });

    const partes: Record<string, string> = {};
    for (const parte of formatador.formatToParts(data)) {
      if (parte.type !== 'literal') {
        partes[parte.type] = parte.value;
      }
    }
    return partes;
  }

  private deslocamentoEmMinutos(
    data: Date,
    partes: Record<string, string>,
  ): number {
    const comoSeFosseUtc = Date.UTC(
      Number(partes.year),
      Number(partes.month) - 1,
      Number(partes.day),
      Number(partes.hour),
      Number(partes.minute),
      Number(partes.second),
    );
    const semMilissegundos = data.getTime() - data.getMilliseconds();

    return Math.round((comoSeFosseUtc - semMilissegundos) / 60_000);
  }

  private doisDigitos(valor: number): string {
    return String(valor).padStart(2, '0');
  }
}
