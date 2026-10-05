import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Papel } from '@prisma/client';

import {
  AtualizarCredenciaisDto,
  AtualizarStatusDto,
  AtualizarUsuarioDto,
  CriarUsuarioDto,
} from './dto/usuario.dto';
import { ImportacaoService, ResultadoDaImportacao } from './importacao.service';
import { ListarUsuariosDto } from './dto/listar-usuarios.dto';
import type {
  EntregaPendenteDaFila,
  ItemDeAgendaAuditado,
  UsuarioDetalhado,
  UsuarioResumido,
} from './tipos';
import { UsuariosService } from './usuarios.service';
import { Papeis, UsuarioAtual } from '../auth/decorators';
import type { UsuarioAutenticado } from '../auth/tipos';
import { PaginacaoDto } from '../comum/paginacao/paginacao.dto';
import { PlanilhaInvalida } from '../comum/erros/erros-de-dominio';
import type { RespostaPaginada } from '../comum/paginacao/resposta-paginada';

/** Teto do arquivo de importação. */
const TAMANHO_MAXIMO_DA_PLANILHA = 10 * 1024 * 1024;

/** Todas as rotas de /usuarios são exclusivas do Super Admin (§5.2). */
@Papeis(Papel.SUPER_ADMIN)
@Controller('usuarios')
export class UsuariosController {
  constructor(
    private readonly usuarios: UsuariosService,
    private readonly importacao: ImportacaoService,
  ) {}

  @Get()
  async listar(
    @Query() filtros: ListarUsuariosDto,
  ): Promise<RespostaPaginada<UsuarioResumido>> {
    return this.usuarios.listar(filtros);
  }

  // As duas rotas de importação vêm antes de `:id`: declaradas depois, o Nest
  // casaria "importar" como se fosse um id.
  @Get('importar/modelo')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="modelo-importacao.csv"')
  baixarModelo(): string {
    return this.importacao.gerarModelo();
  }

  @Post('importar')
  @UseInterceptors(
    FileInterceptor('arquivo', {
      limits: { fileSize: TAMANHO_MAXIMO_DA_PLANILHA },
    }),
  )
  async importar(
    @UsuarioAtual() superAdmin: UsuarioAutenticado,
    @UploadedFile() arquivo?: Express.Multer.File,
  ): Promise<ResultadoDaImportacao> {
    if (arquivo === undefined) {
      throw new PlanilhaInvalida(
        'Envie o arquivo no campo "arquivo" (multipart/form-data).',
      );
    }

    return this.importacao.importar(
      arquivo.originalname,
      arquivo.buffer,
      superAdmin.id,
    );
  }

  /**
   * Fila de credenciais a entregar em mãos. Também declarada antes de `:id`.
   *
   * Existe porque a escola não pode enviar e-mail pelo domínio do Centro Paula
   * Souza — ver docs/pendencias-tecnicas.md, item 2.
   */
  @Get('entregas-pendentes')
  async entregasPendentes(
    @Query() paginacao: PaginacaoDto,
  ): Promise<RespostaPaginada<EntregaPendenteDaFila>> {
    return this.usuarios.listarEntregasPendentes(paginacao);
  }

  @Post('entregas-pendentes/:id/concluir')
  @HttpCode(HttpStatus.NO_CONTENT)
  async concluirEntrega(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() superAdmin: UsuarioAutenticado,
  ): Promise<void> {
    await this.usuarios.concluirEntrega(id, superAdmin.id);
  }

  @Post()
  async criar(
    @Body() dto: CriarUsuarioDto,
    @UsuarioAtual() superAdmin: UsuarioAutenticado,
  ): Promise<{ usuario: UsuarioDetalhado; senhaProvisoria: string }> {
    return this.usuarios.criar(dto, superAdmin.id);
  }

  @Get(':id')
  async buscar(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<UsuarioDetalhado> {
    return this.usuarios.buscar(id);
  }

  @Patch(':id')
  async atualizar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AtualizarUsuarioDto,
    @UsuarioAtual() superAdmin: UsuarioAutenticado,
  ): Promise<UsuarioDetalhado> {
    return this.usuarios.atualizar(id, dto, superAdmin.id);
  }

  @Patch(':id/credenciais')
  async atualizarCredenciais(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AtualizarCredenciaisDto,
    @UsuarioAtual() superAdmin: UsuarioAutenticado,
  ): Promise<{ usuario: UsuarioDetalhado; sessoesEncerradas: number }> {
    return this.usuarios.atualizarCredenciais(id, dto, superAdmin.id);
  }

  @Post(':id/resetar-senha')
  @HttpCode(HttpStatus.OK)
  async resetarSenha(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() superAdmin: UsuarioAutenticado,
  ): Promise<{ senhaProvisoria: string }> {
    return this.usuarios.resetarSenha(id, superAdmin.id);
  }

  @Patch(':id/status')
  async atualizarStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AtualizarStatusDto,
    @UsuarioAtual() superAdmin: UsuarioAutenticado,
  ): Promise<UsuarioDetalhado> {
    return this.usuarios.atualizarStatus(id, dto, superAdmin.id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async excluir(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() superAdmin: UsuarioAutenticado,
  ): Promise<void> {
    await this.usuarios.excluir(id, superAdmin.id);
  }

  @Get(':id/agenda')
  async agenda(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() paginacao: PaginacaoDto,
  ): Promise<RespostaPaginada<ItemDeAgendaAuditado>> {
    return this.usuarios.agendaDe(id, paginacao);
  }
}
