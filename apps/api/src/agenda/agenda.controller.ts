import { Controller, Get, Header, Query } from '@nestjs/common';
import { Papel } from '@prisma/client';

import { AgendaService } from './agenda.service';
import { ListarAgendaDto } from './dto/listar-agenda.dto';
import type { ItemDeAgenda } from './tipos';
import { Papeis, UsuarioAtual } from '../auth/decorators';
import type { UsuarioAutenticado } from '../auth/tipos';
import type { RespostaPaginada } from '../comum/paginacao/resposta-paginada';

/** Leitura da agenda do aluno logado (§5.8). */
@Papeis(Papel.ALUNO)
@Controller('agenda')
export class AgendaController {
  constructor(private readonly agenda: AgendaService) {}

  @Get()
  async listar(
    @Query() filtros: ListarAgendaDto,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<RespostaPaginada<ItemDeAgenda>> {
    return this.agenda.listar(usuario.id, filtros);
  }

  @Get('proximos')
  async proximos(
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<ItemDeAgenda[]> {
    return this.agenda.proximos(usuario.id);
  }

  @Get('exportar.ics')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="agenda.ics"')
  async exportarIcs(
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<string> {
    return this.agenda.exportarIcs(usuario.id);
  }
}
