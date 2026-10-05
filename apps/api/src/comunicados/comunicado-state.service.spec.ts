import { StatusComunicado } from '@prisma/client';

import { ComunicadoStateService } from './comunicado-state.service';
import { TransicaoInvalida } from '../comum/erros/erros-de-dominio';

const S = StatusComunicado;
const servico = new ComunicadoStateService();

/** Cada par é uma seta do diagrama da seção 6.1. */
const PERMITIDAS: ReadonlyArray<[StatusComunicado, StatusComunicado]> = [
  [S.RASCUNHO, S.AGUARDANDO_AUTORIZACAO],
  [S.RASCUNHO, S.PUBLICADO],
  [S.AGUARDANDO_AUTORIZACAO, S.AUTORIZADO],
  [S.AGUARDANDO_AUTORIZACAO, S.REJEITADO],
  [S.AGUARDANDO_AUTORIZACAO, S.RASCUNHO],
  [S.AUTORIZADO, S.PUBLICADO],
  [S.AUTORIZADO, S.RASCUNHO],
  [S.REJEITADO, S.RASCUNHO],
  [S.PUBLICADO, S.RASCUNHO],
  [S.PUBLICADO, S.ARQUIVADO],
];

const TODOS = Object.values(S);

describe('ComunicadoStateService — transições da seção 6.1', () => {
  it.each(PERMITIDAS)('permite %s -> %s', (de, para) => {
    expect(servico.podeTransitar(de, para)).toBe(true);
    expect(() => servico.garantirTransicao(de, para)).not.toThrow();
  });

  it('recusa tudo que não está no diagrama', () => {
    const permitidas = new Set(PERMITIDAS.map(([de, para]) => `${de}->${para}`));

    for (const de of TODOS) {
      for (const para of TODOS) {
        if (permitidas.has(`${de}->${para}`)) continue;

        expect(servico.podeTransitar(de, para)).toBe(false);
        expect(() => servico.garantirTransicao(de, para)).toThrow(
          TransicaoInvalida,
        );
      }
    }
  });

  it('ARQUIVADO é terminal', () => {
    expect(servico.transicoesDe(S.ARQUIVADO)).toEqual([]);
  });

  it('nenhum estado transita para si mesmo', () => {
    for (const status of TODOS) {
      expect(servico.podeTransitar(status, status)).toBe(false);
    }
  });

  it('o erro carrega as transições possíveis nos detalhes', () => {
    try {
      servico.garantirTransicao(S.ARQUIVADO, S.PUBLICADO);
      throw new Error('deveria ter lançado');
    } catch (erro: unknown) {
      expect(erro).toBeInstanceOf(TransicaoInvalida);
      expect((erro as TransicaoInvalida).codigo).toBe('TRANSICAO_INVALIDA');
      expect((erro as TransicaoInvalida).getStatus()).toBe(409);
      expect((erro as TransicaoInvalida).detalhes).toEqual({
        de: S.ARQUIVADO,
        para: S.PUBLICADO,
        permitidas: [],
      });
    }
  });

  it('não existe caminho direto de RASCUNHO para AUTORIZADO', () => {
    // O grêmio precisa solicitar e alguém precisa aprovar.
    expect(servico.podeTransitar(S.RASCUNHO, S.AUTORIZADO)).toBe(false);
  });

  it('rejeitado volta para rascunho antes de reenviar', () => {
    expect(servico.podeTransitar(S.REJEITADO, S.AGUARDANDO_AUTORIZACAO)).toBe(
      false,
    );
    expect(servico.podeTransitar(S.REJEITADO, S.RASCUNHO)).toBe(true);
  });
});

describe('ComunicadoStateService — edição', () => {
  it.each([S.RASCUNHO, S.REJEITADO, S.PUBLICADO, S.AUTORIZADO])(
    'permite editar em %s',
    (status) => {
      expect(servico.podeEditar(status)).toBe(true);
      expect(() => servico.garantirEditavel(status)).not.toThrow();
    },
  );

  it.each([S.AGUARDANDO_AUTORIZACAO, S.ARQUIVADO])(
    'recusa editar em %s',
    (status) => {
      expect(servico.podeEditar(status)).toBe(false);
      expect(() => servico.garantirEditavel(status)).toThrow(TransicaoInvalida);
    },
  );

  it('editar um AUTORIZADO invalida a autorização e volta para RASCUNHO', () => {
    expect(servico.statusDepoisDeEditar(S.AUTORIZADO)).toBe(S.RASCUNHO);
  });

  it('editar um REJEITADO o devolve para RASCUNHO, para poder ser reenviado (§6.1)', () => {
    expect(servico.statusDepoisDeEditar(S.REJEITADO)).toBe(S.RASCUNHO);
  });

  it.each([S.RASCUNHO, S.PUBLICADO])(
    'editar em %s não muda o status',
    (status) => {
      expect(servico.statusDepoisDeEditar(status)).toBe(status);
    },
  );
});
