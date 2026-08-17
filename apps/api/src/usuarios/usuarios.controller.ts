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
  ItemDeAgendaAuditado,
  UsuarioDetalhado,
  UsuarioResumido,
} from './tipos';
import { UsuariosService } from './usuarios.service';
import { Papeis } from '../auth/decorators';
import { PaginacaoDto } from '../comum/paginacao/paginacao.dto';
import { PlanilhaInvalida } from '../comum/erros/erros-adicionais';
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
    @UploadedFile() arquivo?: Express.Multer.File,
  ): Promise<ResultadoDaImportacao> {
    if (arquivo === undefined) {
      throw new PlanilhaInvalida(
        'Envie o arquivo no campo "arquivo" (multipart/form-data).',
      );
    }

    return this.importacao.importar(arquivo.originalname, arquivo.buffer);
  }

  @Post()
  async criar(
    @Body() dto: CriarUsuarioDto,
  ): Promise<{ usuario: UsuarioDetalhado; senhaProvisoria: string }> {
    return this.usuarios.criar(dto);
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
  ): Promise<UsuarioDetalhado> {
    return this.usuarios.atualizar(id, dto);
  }

  @Patch(':id/credenciais')
  async atualizarCredenciais(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AtualizarCredenciaisDto,
  ): Promise<{ usuario: UsuarioDetalhado; sessoesEncerradas: number }> {
    return this.usuarios.atualizarCredenciais(id, dto);
  }

  @Post(':id/resetar-senha')
  @HttpCode(HttpStatus.OK)
  async resetarSenha(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ senhaProvisoria: string }> {
    return this.usuarios.resetarSenha(id);
  }

  @Patch(':id/status')
  async atualizarStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AtualizarStatusDto,
  ): Promise<UsuarioDetalhado> {
    return this.usuarios.atualizarStatus(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async excluir(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.usuarios.excluir(id);
  }

  @Get(':id/agenda')
  async agenda(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() paginacao: PaginacaoDto,
  ): Promise<RespostaPaginada<ItemDeAgendaAuditado>> {
    return this.usuarios.agendaDe(id, paginacao);
  }
}
