import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

import { CODIGO_ERRO_INTERNO } from './codigos-de-erro';
import { DetalhesDoErro, ErroDeDominio } from './erro-de-dominio';
import { RespostaDeErro } from './resposta-de-erro';
import { RelogioService } from '../relogio/relogio.service';

/**
 * Serializa toda exceção no formato da seção 4 da especificação.
 *
 * Três casos:
 * 1. `ErroDeDominio` — usa o `codigo` da tabela 4.1.
 * 2. `HttpException` do Nest (ex.: o 400 do ValidationPipe) — o código vira o nome
 *    do status HTTP, já que a tabela 4.1 não cobre esses casos.
 * 3. Qualquer outra coisa — 500 com mensagem genérica; o detalhe vai para o log,
 *    nunca para a resposta.
 */
@Catch()
export class FiltroDeExcecaoGlobal implements ExceptionFilter {
  private readonly logger = new Logger(FiltroDeExcecaoGlobal.name);

  constructor(private readonly relogio: RelogioService) {}

  catch(excecao: unknown, host: ArgumentsHost): void {
    const contextoHttp = host.switchToHttp();
    const resposta = contextoHttp.getResponse<Response>();
    const requisicao = contextoHttp.getRequest<Request>();

    const corpo = this.montarCorpo(excecao, requisicao.url);

    if (corpo.statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `${requisicao.method} ${requisicao.url} -> ${corpo.statusCode}`,
        excecao instanceof Error ? excecao.stack : String(excecao),
      );
    }

    resposta.status(corpo.statusCode).json(corpo);
  }

  private montarCorpo(excecao: unknown, caminho: string): RespostaDeErro {
    const timestamp = this.relogio.agora().toISOString();

    if (excecao instanceof ErroDeDominio) {
      return {
        statusCode: excecao.getStatus(),
        codigo: excecao.codigo,
        mensagem: excecao.message,
        detalhes: excecao.detalhes,
        timestamp,
        caminho,
      };
    }

    if (excecao instanceof HttpException) {
      const statusCode = excecao.getStatus();
      const conteudo = excecao.getResponse();

      return {
        statusCode,
        codigo: this.nomeDoStatus(statusCode),
        mensagem: this.mensagemDe(conteudo, excecao.message, statusCode),
        detalhes: this.detalhesDe(conteudo),
        timestamp,
        caminho,
      };
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      codigo: CODIGO_ERRO_INTERNO,
      mensagem: 'Erro interno do servidor.',
      detalhes: null,
      timestamp,
      caminho,
    };
  }

  private nomeDoStatus(statusCode: number): string {
    const nome = HttpStatus[statusCode] as string | undefined;
    return nome ?? CODIGO_ERRO_INTERNO;
  }

  /**
   * O ValidationPipe devolve `message` como array. Nesse caso a mensagem vira a
   * primeira violação e a lista inteira vai para `detalhes.mensagens`.
   */
  private mensagemDe(
    conteudo: unknown,
    padrao: string,
    statusCode: number,
  ): string {
    if (typeof conteudo === 'string') {
      return conteudo;
    }

    const mensagem = this.campo(conteudo, 'message');

    if (typeof mensagem === 'string') {
      return this.emPortugues(mensagem, statusCode);
    }

    if (Array.isArray(mensagem) && typeof mensagem[0] === 'string') {
      return mensagem[0];
    }

    return padrao;
  }

  /** As mensagens que o próprio Nest e o Express produzem, em inglês. */
  private emPortugues(mensagem: string, statusCode: number): string {
    if (/^Validation failed \(/.test(mensagem)) {
      return 'Parâmetro da rota inválido.';
    }
    if (/^Cannot (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) /.test(mensagem)) {
      return 'Rota não encontrada.';
    }
    if (statusCode === 413) {
      return 'O arquivo ou o conteúdo enviado é grande demais.';
    }
    if (statusCode === 400 && /JSON/.test(mensagem)) {
      return 'O corpo da requisição não é um JSON válido.';
    }
    return mensagem;
  }

  private detalhesDe(conteudo: unknown): DetalhesDoErro | null {
    const mensagem = this.campo(conteudo, 'message');

    if (Array.isArray(mensagem)) {
      // `campos` vem do ValidationPipe (ver comum/validacao).
      const campos = this.campo(conteudo, 'campos');
      return { mensagens: mensagem, ...(campos === undefined ? {} : { campos }) };
    }

    return null;
  }

  private campo(conteudo: unknown, chave: string): unknown {
    if (typeof conteudo !== 'object' || conteudo === null) {
      return undefined;
    }

    return (conteudo as Record<string, unknown>)[chave];
  }
}
