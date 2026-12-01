import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { Papel } from '@prisma/client';

import {
  ExportarParticipantesDto,
  ListarParticipantesDto,
} from './dto/participantes.dto';
import { RelatoriosService } from './relatorios.service';
import { MetricasDoComunicado, Participante } from './tipos';
import { Papeis, UsuarioAtual } from '../auth/decorators';
import type { UsuarioAutenticado } from '../auth/tipos';
import type { RespostaPaginada } from '../comum/paginacao/resposta-paginada';
import { RespondeArquivo, RespondePaginado } from '../comum/openapi/respostas';

/**
 * Relatórios de engajamento de um comunicado (§5.9).
 *
 * As rotas ficam sob `/comunicados/:id`, como pede a especificação, mas moram
 * num módulo próprio: só leem, e não têm nada a ver com o ciclo de vida do
 * comunicado.
 */
@Papeis(Papel.ADMIN, Papel.GREMIO, Papel.SUPER_ADMIN)
@Controller('comunicados/:id')
export class RelatoriosController {
  constructor(private readonly relatorios: RelatoriosService) {}

  /** Autor e Super Admin; o service aplica a posse. */
  @RespondePaginado(Participante)
  @Get('participantes')
  async participantes(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() filtros: ListarParticipantesDto,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<RespostaPaginada<Participante>> {
    return this.relatorios.participantes(id, filtros, usuario);
  }

  /** Autor e Super Admin. Cada download vai para o log de auditoria. */
  @RespondeArquivo('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv')
  @Get('participantes/exportar')
  // Lista nominal com justificativas: nenhum proxy ou navegador guarda cópia.
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async exportar(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() filtros: ExportarParticipantesDto,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<StreamableFile> {
    const arquivo = await this.relatorios.exportar(id, filtros, usuario);

    return new StreamableFile(arquivo.conteudo, {
      type: arquivo.mimeType,
      length: arquivo.conteudo.length,
      disposition:
        `attachment; filename="${arquivo.nomeArquivo}"; ` +
        `filename*=UTF-8''${encodeURIComponent(arquivo.nomeArquivo)}`,
    });
  }

  /** Qualquer gestor: só números, sem nome de ninguém. */
  @Get('metricas')
  async metricas(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<MetricasDoComunicado> {
    return this.relatorios.metricas(id);
  }
}
