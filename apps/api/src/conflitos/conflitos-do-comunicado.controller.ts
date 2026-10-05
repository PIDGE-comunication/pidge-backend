import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { Papel } from '@prisma/client';

import { ConflitoService } from './conflito.service';
import { VerificarConflitosDto } from './dto/conflito.dto';
import type { ConflitoDaResposta, ResultadoDaVerificacao } from './tipos';
import { Papeis } from '../auth/decorators';

/**
 * As duas rotas de conflito que a §5.4 põe sob `/comunicados`. Moram aqui, e
 * não no módulo de comunicados, porque tudo o que fazem é detecção e leitura
 * de conflito.
 */
@Papeis(Papel.ADMIN, Papel.GREMIO, Papel.SUPER_ADMIN)
@Controller('comunicados')
export class ConflitosDoComunicadoController {
  constructor(private readonly conflitos: ConflitoService) {}

  /** Dry-run: diz o que a publicação encontraria, sem gravar nada. */
  @Post('verificar-conflitos')
  @HttpCode(HttpStatus.OK)
  async verificar(
    @Body() dto: VerificarConflitosDto,
  ): Promise<ResultadoDaVerificacao> {
    return this.conflitos.verificar(dto);
  }

  @Get(':id/conflitos')
  async doComunicado(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ConflitoDaResposta[]> {
    return this.conflitos.doComunicado(id);
  }
}
