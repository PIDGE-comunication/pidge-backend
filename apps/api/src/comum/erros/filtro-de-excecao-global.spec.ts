import {
  ArgumentsHost,
  BadRequestException,
  Logger,
  NotFoundException,
} from '@nestjs/common';

import { FiltroDeExcecaoGlobal } from './filtro-de-excecao-global';
import { ConflitoDeAgenda } from './erros-de-dominio';
import { RespostaDeErro } from './resposta-de-erro';
import { RelogioService } from '../relogio/relogio.service';

const TIMESTAMP_FIXO = '2026-08-16T13:00:00.000Z';
const CAMINHO = '/api/v1/comunicados/uuid/publicar';

function criarCenario(caminho = CAMINHO) {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });

  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ url: caminho, method: 'POST' }),
    }),
  } as unknown as ArgumentsHost;

  const relogio = { agora: () => new Date(TIMESTAMP_FIXO) } as RelogioService;
  const filtro = new FiltroDeExcecaoGlobal(relogio);

  const corpoEnviado = (): RespostaDeErro =>
    json.mock.calls[0][0] as RespostaDeErro;

  return { filtro, host, status, json, corpoEnviado };
}

describe('FiltroDeExcecaoGlobal', () => {
  it('serializa um ErroDeDominio no formato da seção 4', () => {
    const { filtro, host, status, corpoEnviado } = criarCenario();

    filtro.catch(
      new ConflitoDeAgenda(
        'Existem 2 comunicados conflitantes para o mesmo público.',
        { conflitos: ['uuid-a', 'uuid-b'] },
      ),
      host,
    );

    expect(status).toHaveBeenCalledWith(409);
    expect(corpoEnviado()).toEqual({
      statusCode: 409,
      codigo: 'CONFLITO_DE_AGENDA',
      mensagem: 'Existem 2 comunicados conflitantes para o mesmo público.',
      detalhes: { conflitos: ['uuid-a', 'uuid-b'] },
      timestamp: TIMESTAMP_FIXO,
      caminho: CAMINHO,
    });
  });

  it('devolve exatamente as seis chaves do contrato', () => {
    const { filtro, host, corpoEnviado } = criarCenario();

    filtro.catch(new ConflitoDeAgenda(), host);

    expect(Object.keys(corpoEnviado()).sort()).toEqual([
      'caminho',
      'codigo',
      'detalhes',
      'mensagem',
      'statusCode',
      'timestamp',
    ]);
  });

  it('traduz o 400 do ValidationPipe usando o nome do status como código', () => {
    const { filtro, host, status, corpoEnviado } = criarCenario();

    filtro.catch(
      new BadRequestException({
        message: ['titulo deve ser uma string', 'nivel é inválido'],
        error: 'Bad Request',
        statusCode: 400,
      }),
      host,
    );

    expect(status).toHaveBeenCalledWith(400);
    expect(corpoEnviado()).toMatchObject({
      statusCode: 400,
      codigo: 'BAD_REQUEST',
      mensagem: 'titulo deve ser uma string',
      detalhes: {
        mensagens: ['titulo deve ser uma string', 'nivel é inválido'],
      },
    });
  });

  it('traduz HttpException simples do Nest', () => {
    const { filtro, host, status, corpoEnviado } = criarCenario();

    filtro.catch(new NotFoundException('Comunicado não encontrado'), host);

    expect(status).toHaveBeenCalledWith(404);
    expect(corpoEnviado()).toMatchObject({
      codigo: 'NOT_FOUND',
      mensagem: 'Comunicado não encontrado',
      detalhes: null,
    });
  });

  it('não vaza detalhe de erro inesperado', () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { filtro, host, status, corpoEnviado } = criarCenario();

    filtro.catch(new Error('connect ECONNREFUSED 127.0.0.1:5432'), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(corpoEnviado()).toMatchObject({
      statusCode: 500,
      codigo: 'ERRO_INTERNO',
      mensagem: 'Erro interno do servidor.',
      detalhes: null,
    });
    expect(JSON.stringify(corpoEnviado())).not.toContain('ECONNREFUSED');
  });

  it('registra no log apenas os erros 5xx', () => {
    const log = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    const cenarioDominio = criarCenario();
    cenarioDominio.filtro.catch(new ConflitoDeAgenda(), cenarioDominio.host);
    expect(log).not.toHaveBeenCalled();

    const cenarioInterno = criarCenario();
    cenarioInterno.filtro.catch(new Error('boom'), cenarioInterno.host);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('usa o caminho da requisição', () => {
    const { filtro, host, corpoEnviado } = criarCenario('/api/v1/agenda');

    filtro.catch(new ConflitoDeAgenda(), host);

    expect(corpoEnviado().caminho).toBe('/api/v1/agenda');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });
});
