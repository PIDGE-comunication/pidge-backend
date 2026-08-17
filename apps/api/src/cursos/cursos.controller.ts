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
} from '@nestjs/common';
import { Curso, Papel } from '@prisma/client';

import { AtualizarCursoDto, CriarCursoDto } from './dto/curso.dto';
import { CursosService } from './cursos.service';
import { Papeis } from '../auth/decorators';

@Controller('cursos')
export class CursosController {
  constructor(private readonly cursos: CursosService) {}

  /** Qualquer usuário autenticado: o front usa para montar filtros. */
  @Get()
  async listar(): Promise<Curso[]> {
    return this.cursos.listarAtivos();
  }

  @Papeis(Papel.SUPER_ADMIN)
  @Post()
  async criar(@Body() dto: CriarCursoDto): Promise<Curso> {
    return this.cursos.criar(dto);
  }

  @Papeis(Papel.SUPER_ADMIN)
  @Patch(':id')
  async atualizar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AtualizarCursoDto,
  ): Promise<Curso> {
    return this.cursos.atualizar(id, dto);
  }

  @Papeis(Papel.SUPER_ADMIN)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async excluir(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.cursos.excluir(id);
  }
}
