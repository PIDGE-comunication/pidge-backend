import {
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { Papel } from '@prisma/client';

import { AutorizacoesService } from './autorizacoes.service';
import type { SolicitacaoDaResposta } from './tipos';
import { Papeis, UsuarioAtual } from '../auth/decorators';
import type { UsuarioAutenticado } from '../auth/tipos';

/**
 * O lado do grêmio: solicitar e cancelar (§5.6). As rotas ficam sob
 * `/comunicados/:id`, como pede a especificação, mas moram aqui porque o que
 * criam e encerram é a solicitação.
 */
@Papeis(Papel.GREMIO)
@Controller('comunicados/:id/autorizacao')
export class AutorizacaoDoComunicadoController {
  constructor(private readonly autorizacoes: AutorizacoesService) {}

  @Post()
  async solicitar(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<SolicitacaoDaResposta> {
    return this.autorizacoes.solicitar(id, usuario);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  async cancelar(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<void> {
    await this.autorizacoes.cancelar(id, usuario);
  }
}
