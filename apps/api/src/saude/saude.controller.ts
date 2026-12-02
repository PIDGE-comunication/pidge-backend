import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';

import { SaudeService } from './saude.service';
import type { RespostaDeSaude } from './tipos';
import { Publico } from '../auth/decorators';

/** Para o healthcheck do contêiner e o monitoramento: 503 sem banco. */
@Controller('saude')
export class SaudeController {
  constructor(private readonly saude: SaudeService) {}

  @Publico()
  @Get()
  async verificar(
    @Res({ passthrough: true }) resposta: Response,
  ): Promise<RespostaDeSaude> {
    const resultado = await this.saude.verificar();

    if (!resultado.banco) {
      resposta.status(HttpStatus.SERVICE_UNAVAILABLE);
    }

    return resultado;
  }
}
