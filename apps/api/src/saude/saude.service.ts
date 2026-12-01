import { Injectable, Logger } from '@nestjs/common';

import type { RespostaDeSaude } from './tipos';
import { PrismaService } from '../comum/prisma/prisma.service';

@Injectable()
export class SaudeService {
  private readonly log = new Logger(SaudeService.name);

  constructor(private readonly prisma: PrismaService) {}

  async verificar(): Promise<RespostaDeSaude> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'OK', banco: true };
    } catch (erro) {
      // A rota é pública: o motivo vai para o log, não para a resposta.
      this.log.error(
        'Banco indisponível.',
        erro instanceof Error ? erro.stack : undefined,
      );
      return { status: 'INDISPONIVEL', banco: false };
    }
  }
}
