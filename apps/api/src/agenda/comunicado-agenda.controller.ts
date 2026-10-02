import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { Papel } from '@prisma/client';

import { AgendaService } from './agenda.service';
import { DispensaDto } from './dto/dispensa.dto';
import type { ItemDeAgenda } from './tipos';
import { Papeis, UsuarioAtual } from '../auth/decorators';
import type { UsuarioAutenticado } from '../auth/tipos';

/**
 * O que o aluno faz com um comunicado na própria agenda (§5.8).
 *
 * As rotas ficam sob `/comunicados/:id`, como a especificação as desenha, mas
 * moram aqui: mexem em `ItemAgenda`, não no comunicado.
 */
@Papeis(Papel.ALUNO)
@Controller('comunicados/:id')
export class ComunicadoAgendaController {
  constructor(private readonly agenda: AgendaService) {}

  @Post('agenda')
  @HttpCode(HttpStatus.OK)
  async marcar(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<ItemDeAgenda> {
    return this.agenda.marcar(id, usuario);
  }

  @Delete('agenda')
  @HttpCode(HttpStatus.NO_CONTENT)
  async desmarcar(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<void> {
    await this.agenda.desmarcar(id, usuario);
  }

  @Post('dispensa')
  @HttpCode(HttpStatus.OK)
  async dispensar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DispensaDto,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<ItemDeAgenda> {
    return this.agenda.dispensar(id, dto, usuario);
  }

  @Delete('dispensa')
  @HttpCode(HttpStatus.NO_CONTENT)
  async cancelarDispensa(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<void> {
    await this.agenda.cancelarDispensa(id, usuario);
  }

  @Post('leitura')
  @HttpCode(HttpStatus.OK)
  async registrarLeitura(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<ItemDeAgenda> {
    return this.agenda.registrarLeitura(id, usuario);
  }
}
