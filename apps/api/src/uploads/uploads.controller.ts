import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Papel } from '@prisma/client';

import { TAMANHO_MAXIMO_DO_ANEXO } from './tipo-de-arquivo';
import { UploadCriado } from './tipos';
import { UploadsService } from './uploads.service';
import { Papeis, UsuarioAtual } from '../auth/decorators';
import type { UsuarioAutenticado } from '../auth/tipos';
import { RespondeArquivo } from '../comum/openapi/respostas';
import { ApiBody, ApiConsumes } from '@nestjs/swagger';

/** Anexos de comunicado (§5.5). */
@Controller('uploads')
export class UploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @Papeis(Papel.ADMIN, Papel.GREMIO, Papel.SUPER_ADMIN)
  @Post()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['arquivo'],
      properties: { arquivo: { type: 'string', format: 'binary' } },
    },
  })
  @UseInterceptors(
    FileInterceptor('arquivo', {
      limits: { fileSize: TAMANHO_MAXIMO_DO_ANEXO },
    }),
  )
  async enviar(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @UploadedFile() arquivo?: Express.Multer.File,
  ): Promise<UploadCriado> {
    return this.uploads.enviar(arquivo, usuario);
  }

  @Papeis(Papel.ADMIN, Papel.GREMIO, Papel.SUPER_ADMIN)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remover(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<void> {
    await this.uploads.remover(id, usuario);
  }

  /**
   * O conteúdo do anexo. Exige login, como todo o resto: anexo de rascunho ou
   * de comunicado segmentado não pode abrir para quem só tem o link. O escopo
   * por papel é aplicado no service.
   */
  @RespondeArquivo('image/png', 'image/jpeg', 'image/webp', 'application/pdf')
  @Get(':id/arquivo')
  // O tipo gravado já foi conferido contra o conteúdo; o navegador não precisa
  // (nem deve) tentar adivinhar outro.
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, no-store')
  async baixar(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioAtual() usuario: UsuarioAutenticado,
  ): Promise<StreamableFile> {
    const arquivo = await this.uploads.baixar(id, usuario);

    return new StreamableFile(arquivo.conteudo, {
      type: arquivo.mimeType,
      length: arquivo.conteudo.length,
      disposition: `inline; filename*=UTF-8''${encodeURIComponent(arquivo.nomeArquivo)}`,
    });
  }
}
