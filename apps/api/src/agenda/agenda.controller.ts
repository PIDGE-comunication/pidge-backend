import { Controller, Get, Header, Query } from '@nestjs/common';
import { Papel } from '@prisma/client';

import { AgendaService } from './agenda.service';
import { ListarAgendaDto } from './dto/listar-agenda.dto';
import { ItemDaAgenda } from './tipos';
import { Papeis, UsuarioAtual } from '../auth/decorators';
import type { UsuarioAutenticado } from '../auth/tipos';
import { RespondeArquivo } from '../comum/openapi/respostas';

/** Leitura da agenda do aluno (§5.8). */
@Papeis(Papel.ALUNO)
@Controller('agenda')
export class AgendaController {
  constructor(private readonly agenda: AgendaService) {}

  @Get()
  async listar(
    @Query() filtros: ListarAgendaDto,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<ItemDaAgenda[]> {
    return this.agenda.listar(filtros, usuario);
  }

  @Get('proximos')
  async proximos(
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<ItemDaAgenda[]> {
    return this.agenda.proximos(usuario);
  }

  @RespondeArquivo('text/calendar')
  @Get('exportar.ics')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="agenda.ics"')
  async exportarIcs(
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<string> {
    return this.agenda.exportarIcs(usuario);
  }
}
