import { Injectable } from '@nestjs/common';

/** O fuso da borda. Exportado para quem formata data para gente ler (planilhas). */
export const FUSO_DA_ESCOLA = 'America/Sao_Paulo';

/**
 * Fonte única de "agora".
 *
 * Existe para que nenhuma regra de negócio chame `new Date()` direto e para que
 * datas possam ser congeladas em teste. Persistência e API são sempre em UTC; converter
 * para `America/Sao_Paulo` é de quem mostra a data (front, planilhas).
 */
@Injectable()
export class RelogioService {
  /** Instante atual, em UTC. */
  agora(): Date {
    return new Date();
  }
}
