import { HttpException } from '@nestjs/common';

import { CODIGOS_DE_ERRO, CodigoDeErro } from './codigos-de-erro';
import { ErroDeDominio } from './erro-de-dominio';
import {
  AguardandoAutorizacao,
  AnexoInvalido,
  AnoLetivoDuplicado,
  AnoLetivoNaoConfigurado,
  AnoLetivoNaoEncontrado,
  AutorizacaoNaoEncontrada,
  ComunicadoNaoEncontrado,
  ConflitoDeAgenda,
  ConflitoNaoEncontrado,
  ContaDesativada,
  CredenciaisInvalidas,
  CredencialIncompativel,
  CursoComAlunos,
  CursoDuplicado,
  CursoInativo,
  CursoNaoEncontrado,
  DispensaNaoPermitida,
  EmailEmUso,
  JanelaInvalida,
  JustificativaObrigatoria,
  MatriculaEmUso,
  MuitasTentativas,
  NaoEAutor,
  NivelIncompativel,
  NotificacaoNaoEncontrada,
  OperacaoNaPropriaConta,
  PlanilhaInvalida,
  RelatorioIndisponivel,
  SegmentoVazio,
  SemPermissao,
  TransicaoInvalida,
  TrocaDeSenhaObrigatoria,
  UsuarioNaoEncontrado,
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

  // Incorporados à tabela em 17/08/2026.
  ['USUARIO_NAO_ENCONTRADO', UsuarioNaoEncontrado],
  ['CURSO_NAO_ENCONTRADO', CursoNaoEncontrado],
  ['COMUNICADO_NAO_ENCONTRADO', ComunicadoNaoEncontrado],
  ['ANO_LETIVO_NAO_ENCONTRADO', AnoLetivoNaoEncontrado],
  ['EMAIL_EM_USO', EmailEmUso],
  ['MATRICULA_EM_USO', MatriculaEmUso],
  ['CURSO_DUPLICADO', CursoDuplicado],
  ['CURSO_COM_ALUNOS', CursoComAlunos],
  ['ANO_LETIVO_DUPLICADO', AnoLetivoDuplicado],
  ['ANO_LETIVO_NAO_CONFIGURADO', AnoLetivoNaoConfigurado],
  ['PLANILHA_INVALIDA', PlanilhaInvalida],
  ['ANEXO_INVALIDO', AnexoInvalido],

  // Incorporado à tabela em 05/10/2026.
  ['NIVEL_INCOMPATIVEL', NivelIncompativel],
  ['CONFLITO_NAO_ENCONTRADO', ConflitoNaoEncontrado],
  ['AUTORIZACAO_NAO_ENCONTRADA', AutorizacaoNaoEncontrada],
  ['NOTIFICACAO_NAO_ENCONTRADA', NotificacaoNaoEncontrada],

  // Incorporados à tabela em 24/11/2026.
  ['RELATORIO_INDISPONIVEL', RelatorioIndisponivel],
  ['OPERACAO_NA_PROPRIA_CONTA', OperacaoNaPropriaConta],
  ['CURSO_INATIVO', CursoInativo],
  ['CREDENCIAL_INCOMPATIVEL', CredencialIncompativel],
  ['MUITAS_TENTATIVAS', MuitasTentativas],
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
