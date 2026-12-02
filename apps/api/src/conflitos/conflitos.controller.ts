import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { Papel } from '@prisma/client';

import { ConflitoService } from './conflito.service';
import {
  AutorizarConvivenciaDto,
  ListarConflitosDto,
} from './dto/conflito.dto';
import { ConflitoDaResposta, ContagemDeConflitos } from './tipos';
import { Papeis, UsuarioAtual } from '../auth/decorators';
import type { UsuarioAutenticado } from '../auth/tipos';
import type { RespostaPaginada } from '../comum/paginacao/resposta-paginada';
import { RespondePaginado } from '../comum/openapi/respostas';

/**
 * Conflitos registrados (§5.7).
 *
 * Não há rota para resolver um conflito: a resolução é consequência de mexer
 * em um dos dois comunicados.
 */
@Papeis(Papel.ADMIN, Papel.GREMIO, Papel.SUPER_ADMIN)
@Controller('conflitos')
export class ConflitosController {
  constructor(private readonly conflitos: ConflitoService) {}

  @RespondePaginado(ConflitoDaResposta)
  @Get()
  async listar(
    @Query() filtros: ListarConflitosDto,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<RespostaPaginada<ConflitoDaResposta>> {
    return this.conflitos.listar(filtros, usuario);
  }

  // Antes de `:id`, senão "contagem" seria lido como um uuid.
  @Get('contagem')
  async contagem(
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<ContagemDeConflitos> {
    return this.conflitos.contarPendentes(usuario);
  }

  @Get(':id')
  async buscar(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<ConflitoDaResposta> {
    return this.conflitos.buscar(id, usuario);
  }

  /** Marca como vistas as notificações do usuário sobre este conflito. */
  @Post(':id/ciente')
  @HttpCode(HttpStatus.NO_CONTENT)
  async marcarCiente(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<void> {
    await this.conflitos.marcarCiente(id, usuario);
  }

  @Papeis(Papel.SUPER_ADMIN)
  @Post(':id/autorizar-convivencia')
  @HttpCode(HttpStatus.OK)
  async autorizarConvivencia(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AutorizarConvivenciaDto,
    @UsuarioAtual() superAdmin: UsuarioAutenticado,
  ): Promise<ConflitoDaResposta> {
    return this.conflitos.autorizarConvivencia(id, dto, superAdmin);
  }
}
