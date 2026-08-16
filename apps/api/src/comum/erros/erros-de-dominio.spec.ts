import { HttpException } from '@nestjs/common';

import { CODIGOS_DE_ERRO, CodigoDeErro } from './codigos-de-erro';
import { ErroDeDominio } from './erro-de-dominio';
import {
  AguardandoAutorizacao,
  ConflitoDeAgenda,
  ContaDesativada,
  CredenciaisInvalidas,
  DispensaNaoPermitida,
  JanelaInvalida,
  JustificativaObrigatoria,
  NaoEAutor,
  SegmentoVazio,
  SemPermissao,
  TransicaoInvalida,
  TrocaDeSenhaObrigatoria,
} from './erros-de-dominio';

type ConstrutorDeErro = new (
  mensagem?: string,
  detalhes?: Record<string, unknown>,
) => ErroDeDominio;

const CASOS: ReadonlyArray<readonly [CodigoDeErro, ConstrutorDeErro]> = [
  ['CREDENCIAIS_INVALIDAS', CredenciaisInvalidas],
  ['CONTA_DESATIVADA', ContaDesativada],
  ['TROCA_DE_SENHA_OBRIGATORIA', TrocaDeSenhaObrigatoria],
  ['SEM_PERMISSAO', SemPermissao],
  ['NAO_E_AUTOR', NaoEAutor],
  ['AGUARDANDO_AUTORIZACAO', AguardandoAutorizacao],
  ['TRANSICAO_INVALIDA', TransicaoInvalida],
  ['CONFLITO_DE_AGENDA', ConflitoDeAgenda],
  ['JUSTIFICATIVA_OBRIGATORIA', JustificativaObrigatoria],
  ['DISPENSA_NAO_PERMITIDA', DispensaNaoPermitida],
  ['SEGMENTO_VAZIO', SegmentoVazio],
  ['JANELA_INVALIDA', JanelaInvalida],
];

describe('Exceções de domínio (tabela 4.1)', () => {
  it('cobre todos os códigos da tabela, sem sobra nem falta', () => {
    const codigosTestados = CASOS.map(([codigo]) => codigo).sort();
    const codigosDaTabela = Object.keys(CODIGOS_DE_ERRO).sort();

    expect(codigosTestados).toEqual(codigosDaTabela);
  });

  describe.each(CASOS)('%s', (codigo, Erro) => {
    it('expõe o código da tabela', () => {
      expect(new Erro().codigo).toBe(codigo);
    });

    it('usa o status HTTP da tabela', () => {
      expect(new Erro().getStatus()).toBe(CODIGOS_DE_ERRO[codigo]);
    });

    it('é um ErroDeDominio e uma HttpException', () => {
      const erro = new Erro();

      expect(erro).toBeInstanceOf(ErroDeDominio);
      expect(erro).toBeInstanceOf(HttpException);
    });

    it('tem mensagem padrão em português e detalhes nulos', () => {
      const erro = new Erro();

      expect(erro.message.length).toBeGreaterThan(0);
      expect(erro.detalhes).toBeNull();
    });

    it('aceita mensagem e detalhes customizados', () => {
      const erro = new Erro('mensagem específica', { alvo: 'uuid-a' });

      expect(erro.message).toBe('mensagem específica');
      expect(erro.detalhes).toEqual({ alvo: 'uuid-a' });
    });
  });

  it('carrega os detalhes no formato do exemplo da seção 4', () => {
    const erro = new ConflitoDeAgenda(
      'Existem 2 comunicados conflitantes para o mesmo público.',
      { conflitos: ['uuid-a', 'uuid-b'] },
    );

    expect(erro.getStatus()).toBe(409);
    expect(erro.codigo).toBe('CONFLITO_DE_AGENDA');
    expect(erro.detalhes).toEqual({ conflitos: ['uuid-a', 'uuid-b'] });
  });
});
