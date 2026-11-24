import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { Papel } from '@prisma/client';

import { ARMAZENAMENTO_DE_ARQUIVOS } from './armazenamento-de-arquivos';
import type { ArmazenamentoDeArquivos } from './armazenamento-de-arquivos';
import {
  detectarTipo,
  TAMANHO_MAXIMO_DO_ANEXO,
  TIPOS_ACEITOS,
} from './tipo-de-arquivo';
import type { ArquivoDoAnexo, ArquivoRecebido, UploadCriado } from './tipos';
import type { UsuarioAutenticado } from '../auth/tipos';
import { ComunicadoPolicyService } from '../comunicados/comunicado-policy.service';
import {
  AnexoInvalido,
  NaoEAutor,
  SemPermissao,
} from '../comum/erros/erros-de-dominio';
import { PrismaService } from '../comum/prisma/prisma.service';

const TAMANHO_MAXIMO_DO_NOME = 255;
const NOME_PADRAO = 'arquivo';

/** Caminho público do conteúdo. O prefixo é o de `main.ts`. */
export function urlDoAnexo(id: string): string {
  return `/api/v1/uploads/${id}/arquivo`;
}

/**
 * Anexos de comunicado (§5.5).
 *
 * A ordem das escritas é o que impede o banco de apontar para um arquivo que
 * não existe: ao enviar, o arquivo é gravado **antes** da linha; ao remover, a
 * linha sai **antes** do arquivo. Se algo falhar no meio, o pior caso é um
 * arquivo sobrando em disco — que `pnpm uploads:conferir` aponta —, nunca um
 * anexo que não abre.
 */
@Injectable()
export class UploadsService {
  private readonly logger = new Logger(UploadsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly politica: ComunicadoPolicyService,
    @Inject(ARMAZENAMENTO_DE_ARQUIVOS)
    private readonly armazenamento: ArmazenamentoDeArquivos,
  ) {}

  /** `POST /uploads` — cria o anexo órfão, a vincular depois por `anexosIds`. */
  async enviar(
    arquivo: ArquivoRecebido | undefined,
    usuario: UsuarioAutenticado,
  ): Promise<UploadCriado> {
    if (arquivo === undefined) {
      throw new AnexoInvalido(
        'Envie o arquivo no campo "arquivo" (multipart/form-data).',
      );
    }

    const mimeType = this.validarConteudo(arquivo);
    const id = randomUUID();

    await this.armazenamento.salvar(id, arquivo.buffer);

    try {
      await this.prisma.anexo.create({
        data: {
          id,
          url: urlDoAnexo(id),
          nomeArquivo: this.limparNome(arquivo.originalname),
          mimeType,
          tamanhoBytes: arquivo.buffer.length,
          enviadoPorId: usuario.id,
        },
      });
    } catch (erro) {
      await this.removerArquivoSemFalhar(id);
      throw erro;
    }

    return { id, url: urlDoAnexo(id), mimeType };
  }

  /**
   * `DELETE /uploads/:id` — só anexo órfão, e só por quem enviou ou pelo Super
   * Admin. Anexo já preso a um comunicado sai pelo `PATCH` do comunicado.
   */
  async remover(id: string, usuario: UsuarioAutenticado): Promise<void> {
    const anexo = await this.prisma.anexo.findUnique({
      where: { id },
      select: { comunicadoId: true, enviadoPorId: true },
    });

    if (anexo === null) {
      throw new AnexoInvalido('Anexo inexistente.', { anexoId: id });
    }

    if (
      usuario.papel !== Papel.SUPER_ADMIN &&
      anexo.enviadoPorId !== usuario.id
    ) {
      throw new NaoEAutor('Apenas quem enviou o anexo pode removê-lo.');
    }

    if (anexo.comunicadoId !== null) {
      throw new AnexoInvalido(
        'Este anexo já está vinculado a um comunicado. Remova-o editando o comunicado.',
        { anexoId: id, comunicadoId: anexo.comunicadoId },
      );
    }

    await this.prisma.anexo.delete({ where: { id } });
    await this.removerArquivoSemFalhar(id);
  }

  /**
   * `GET /uploads/:id/arquivo` — o conteúdo, para quem pode ver.
   *
   * Gestão abre qualquer anexo, como abre qualquer comunicado (§7). Aluno só
   * abre anexo de comunicado que ele consegue abrir; anexo órfão ainda não é de
   * comunicado nenhum e não é para ele.
   */
  async baixar(id: string, usuario: UsuarioAutenticado): Promise<ArquivoDoAnexo> {
    const anexo = await this.prisma.anexo.findUnique({
      where: { id },
      select: {
        mimeType: true,
        nomeArquivo: true,
        comunicado: {
          select: {
            // Com o id, a política também abre o anexo de um comunicado que
            // está na agenda do aluno, mesmo arquivado (§5.8.3).
            id: true,
            autorId: true,
            status: true,
            inicioExibicao: true,
            fimExibicao: true,
            deletadoEm: true,
            segmentos: { select: { cursoId: true, serie: true, turno: true } },
          },
        },
      },
    });

    if (anexo === null) {
      throw new AnexoInvalido('Anexo inexistente.', { anexoId: id });
    }

    if (usuario.papel === Papel.ALUNO) {
      if (anexo.comunicado === null || anexo.comunicado.deletadoEm !== null) {
        throw new SemPermissao('Este anexo não está disponível.');
      }

      await this.politica.garantirPodeVer(anexo.comunicado, usuario);
    }

    return {
      // Linha sem arquivo é falha de integridade, não erro do usuário: o
      // `readFile` lança, o filtro global responde 500 e o log guarda o caminho.
      conteudo: await this.armazenamento.ler(id),
      mimeType: anexo.mimeType,
      nomeArquivo: anexo.nomeArquivo,
    };
  }

  /** Devolve o tipo real do arquivo, ou lança `ANEXO_INVALIDO`. */
  private validarConteudo(arquivo: ArquivoRecebido): string {
    if (arquivo.buffer.length === 0) {
      throw new AnexoInvalido('O arquivo enviado está vazio.');
    }

    // O multer já corta em 5 MB com 413; isto cobre quem chamar o service por
    // outro caminho.
    if (arquivo.buffer.length > TAMANHO_MAXIMO_DO_ANEXO) {
      throw new AnexoInvalido('O arquivo passa do limite de 5 MB.', {
        tamanhoMaximoBytes: TAMANHO_MAXIMO_DO_ANEXO,
      });
    }

    const tipoReal = detectarTipo(arquivo.buffer);

    if (tipoReal === null) {
      throw new AnexoInvalido(
        'Tipo de arquivo não aceito. Envie PNG, JPEG, WebP ou PDF.',
        { tiposAceitos: [...TIPOS_ACEITOS] },
      );
    }

    if (arquivo.mimetype !== tipoReal) {
      throw new AnexoInvalido(
        'O conteúdo do arquivo não corresponde ao tipo informado.',
        { tipoInformado: arquivo.mimetype, tipoDetectado: tipoReal },
      );
    }

    return tipoReal;
  }

  /**
   * O nome original é só rótulo: vai para o banco e para o
   * `Content-Disposition`, nunca para o disco.
   */
  private limparNome(original: string): string {
    // O multer entrega o nome em latin1 mesmo quando o navegador mandou UTF-8,
    // e "relatório.pdf" chegaria como "relatÃ³rio.pdf".
    const emUtf8 = Buffer.from(original, 'latin1').toString('utf8');
    const decodificado = emUtf8.includes('�') ? original : emUtf8;

    const limpo = basename(decodificado.replace(/\\/g, '/'))
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim()
      .slice(0, TAMANHO_MAXIMO_DO_NOME);

    return limpo.length > 0 ? limpo : NOME_PADRAO;
  }

  private async removerArquivoSemFalhar(id: string): Promise<void> {
    try {
      await this.armazenamento.remover(id);
    } catch (erro) {
      this.logger.warn(
        `Arquivo do anexo ${id} ficou no armazenamento: ${
          erro instanceof Error ? erro.message : String(erro)
        }`,
      );
    }
  }
}
