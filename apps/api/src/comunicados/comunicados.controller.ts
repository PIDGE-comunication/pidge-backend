import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Papel } from '@prisma/client';

import { ComunicadosService } from './comunicados.service';
import {
  AtualizarComunicadoDto,
  CriarComunicadoDto,
} from './dto/comunicado.dto';
import { ListarComunicadosDto } from './dto/listar-comunicados.dto';
import { PublicarComunicadoDto } from './dto/publicar.dto';
import { ComunicadoDetalhado, ComunicadoResumido } from './tipos';
import { Papeis, UsuarioAtual } from '../auth/decorators';
import type { UsuarioAutenticado } from '../auth/tipos';
import type { RespostaPaginada } from '../comum/paginacao/resposta-paginada';
import { RespondePaginado } from '../comum/openapi/respostas';

@Controller('comunicados')
export class ComunicadosController {
  constructor(private readonly comunicados: ComunicadosService) {}

  /** Aberta a todos: o escopo por papel é aplicado no service (§5.4). */
  @RespondePaginado(ComunicadoResumido)
  @Get()
  async listar(
    @Query() filtros: ListarComunicadosDto,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<RespostaPaginada<ComunicadoResumido>> {
    return this.comunicados.listar(filtros, usuario);
  }

  // Antes de `:id`, senão "meus" seria lido como um uuid.
  @Papeis(Papel.ADMIN, Papel.GREMIO, Papel.SUPER_ADMIN)
  @RespondePaginado(ComunicadoResumido)
  @Get('meus')
  async meus(
    @Query() filtros: ListarComunicadosDto,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<RespostaPaginada<ComunicadoResumido>> {
    // Atribuição no próprio DTO: o spread perderia o getter `pular` da classe.
    filtros.autorId = usuario.id;
    return this.comunicados.listar(filtros, usuario);
  }

  @Papeis(Papel.ADMIN, Papel.GREMIO, Papel.SUPER_ADMIN)
  @Post()
  async criar(
    @Body() dto: CriarComunicadoDto,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    return this.comunicados.criar(dto, usuario);
  }

  @Get(':id')
  async buscar(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    return this.comunicados.buscar(id, usuario);
  }

  @Papeis(Papel.ADMIN, Papel.GREMIO, Papel.SUPER_ADMIN)
  @Patch(':id')
  async atualizar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AtualizarComunicadoDto,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    return this.comunicados.atualizar(id, dto, usuario);
  }

  @Papeis(Papel.ADMIN, Papel.GREMIO, Papel.SUPER_ADMIN)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async excluir(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<void> {
    await this.comunicados.excluir(id, usuario);
  }

  @Papeis(Papel.ADMIN, Papel.GREMIO, Papel.SUPER_ADMIN)
  @Post(':id/duplicar')
  async duplicar(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    return this.comunicados.duplicar(id, usuario);
  }

  /** Grêmio só passa daqui com o comunicado já AUTORIZADO (§5.4). */
  @Papeis(Papel.ADMIN, Papel.GREMIO, Papel.SUPER_ADMIN)
  @Post(':id/publicar')
  @HttpCode(HttpStatus.OK)
  async publicar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PublicarComunicadoDto,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    return this.comunicados.publicar(id, dto, usuario);
  }

  @Papeis(Papel.ADMIN, Papel.GREMIO, Papel.SUPER_ADMIN)
  @Post(':id/despublicar')
  @HttpCode(HttpStatus.OK)
  async despublicar(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    return this.comunicados.despublicar(id, usuario);
  }

  @Papeis(Papel.ADMIN, Papel.GREMIO, Papel.SUPER_ADMIN)
  @Post(':id/arquivar')
  @HttpCode(HttpStatus.OK)
  async arquivar(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<ComunicadoDetalhado> {
    return this.comunicados.arquivar(id, usuario);
  }
}
