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

import { AutorizacoesService } from './autorizacoes.service';
import {
  AprovarAutorizacaoDto,
  ListarAutorizacoesDto,
  RecusarAutorizacaoDto,
} from './dto/autorizacao.dto';
import {
  ContagemDeAutorizacoes,
  SolicitacaoDaResposta,
  SolicitacaoDetalhada,
} from './tipos';
import { Papeis, UsuarioAtual } from '../auth/decorators';
import type { UsuarioAutenticado } from '../auth/tipos';
import type { RespostaPaginada } from '../comum/paginacao/resposta-paginada';
import { RespondePaginado } from '../comum/openapi/respostas';

/** A fila de revisão do Super Admin (§5.6). */
@Papeis(Papel.SUPER_ADMIN)
@Controller('autorizacoes')
export class AutorizacoesController {
  constructor(private readonly autorizacoes: AutorizacoesService) {}

  @RespondePaginado(SolicitacaoDaResposta)
  @Get()
  async listar(
    @Query() filtros: ListarAutorizacoesDto,
  ): Promise<RespostaPaginada<SolicitacaoDaResposta>> {
    return this.autorizacoes.listar(filtros);
  }

  // Antes de `:id`, senão "contagem" seria lido como um uuid.
  @Get('contagem')
  async contagem(): Promise<ContagemDeAutorizacoes> {
    return this.autorizacoes.contarPendentes();
  }

  /** Também aberta ao grêmio; o service restringe a quem está envolvido. */
  @Papeis(Papel.SUPER_ADMIN, Papel.GREMIO)
  @Get(':id')
  async buscar(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<SolicitacaoDetalhada> {
    return this.autorizacoes.buscar(id, usuario);
  }

  @Post(':id/aprovar')
  @HttpCode(HttpStatus.OK)
  async aprovar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AprovarAutorizacaoDto,
    @UsuarioAtual() superAdmin: UsuarioAutenticado,
  ): Promise<SolicitacaoDaResposta> {
    return this.autorizacoes.aprovar(id, dto, superAdmin);
  }

  @Post(':id/recusar')
  @HttpCode(HttpStatus.OK)
  async recusar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecusarAutorizacaoDto,
    @UsuarioAtual() superAdmin: UsuarioAutenticado,
  ): Promise<SolicitacaoDaResposta> {
    return this.autorizacoes.recusar(id, dto, superAdmin);
  }
}
