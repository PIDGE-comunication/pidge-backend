import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';

import { ListarNotificacoesDto } from './dto/listar-notificacoes.dto';
import { NotificacoesService } from './notificacoes.service';
import { ContagemDeNotificacoes, NotificacaoDaResposta } from './tipos';
import { UsuarioAtual } from '../auth/decorators';
import type { UsuarioAutenticado } from '../auth/tipos';
import type { RespostaPaginada } from '../comum/paginacao/resposta-paginada';
import { NotificacoesMarcadas } from './tipos';
import { RespondePaginado } from '../comum/openapi/respostas';

/**
 * Notificações do usuário logado (§5.10). Sem `@Papeis`: qualquer papel tem as
 * suas, e cada rota só enxerga as do próprio usuário.
 */
@Controller('notificacoes')
export class NotificacoesController {
  constructor(private readonly notificacoes: NotificacoesService) {}

  @RespondePaginado(NotificacaoDaResposta)
  @Get()
  async listar(
    @Query() filtros: ListarNotificacoesDto,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<RespostaPaginada<NotificacaoDaResposta>> {
    return this.notificacoes.listar(filtros, usuario);
  }

  // Antes de `:id`, senão "contagem" seria lido como um uuid.
  @Get('contagem')
  async contagem(
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<ContagemDeNotificacoes> {
    return this.notificacoes.contarNaoLidas(usuario.id);
  }

  @Post('marcar-todas-lidas')
  @HttpCode(HttpStatus.OK)
  async marcarTodasLidas(
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<NotificacoesMarcadas> {
    return this.notificacoes.marcarTodasLidas(usuario);
  }

  @Patch(':id/lida')
  async marcarLida(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<NotificacaoDaResposta> {
    return this.notificacoes.marcarLida(id, usuario);
  }
}
