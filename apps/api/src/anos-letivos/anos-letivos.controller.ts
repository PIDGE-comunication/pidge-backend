import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { Papel } from '@prisma/client';

import { AnosLetivosService } from './anos-letivos.service';
import {
  AtualizarAnoLetivoDto,
  CriarAnoLetivoDto,
} from './dto/ano-letivo.dto';
import { Papeis } from '../auth/decorators';
import { AnoLetivoDaResposta } from './tipos';

@Controller('anos-letivos')
export class AnosLetivosController {
  constructor(private readonly anos: AnosLetivosService) {}

  /** Leitura aberta a qualquer autenticado: o front precisa rotular as telas. */
  @Get()
  async listar(): Promise<AnoLetivoDaResposta[]> {
    return this.anos.listar();
  }

  // Declarada antes de `:ano` para o Nest não ler "corrente" como número.
  @Get('corrente')
  async corrente(): Promise<AnoLetivoDaResposta> {
    return this.anos.corrente();
  }

  @Papeis(Papel.SUPER_ADMIN)
  @Post()
  async criar(@Body() dto: CriarAnoLetivoDto): Promise<AnoLetivoDaResposta> {
    return this.anos.criar(dto);
  }

  @Papeis(Papel.SUPER_ADMIN)
  @Patch(':ano')
  async atualizar(
    @Param('ano', ParseIntPipe) ano: number,
    @Body() dto: AtualizarAnoLetivoDto,
  ): Promise<AnoLetivoDaResposta> {
    return this.anos.atualizar(ano, dto);
  }

  /** A virada de ano, feita pela secretaria no painel. */
  @Papeis(Papel.SUPER_ADMIN)
  @Post(':ano/tornar-corrente')
  async tornarCorrente(
    @Param('ano', ParseIntPipe) ano: number,
  ): Promise<AnoLetivoDaResposta> {
    return this.anos.tornarCorrente(ano);
  }
}
