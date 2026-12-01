import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { getMetadataStorage } from 'class-validator';
import type { MetadataStorage } from 'class-validator';
import type { ValidationMetadata } from 'class-validator/types/metadata/ValidationMetadata';

import {
  erroDeValidacao,
  errosPorCampo,
  traduzirMensagem,
} from './erros-de-validacao';

const SRC = join(__dirname, '..', '..');

/** Toda mensagem padrão que algum DTO do sistema pode produzir. */
function mensagensPadraoEmUso(): string[] {
  for (const arquivo of readdirSync(SRC, { recursive: true, encoding: 'utf8' })) {
    if (arquivo.endsWith('.dto.ts')) require(join(SRC, arquivo));
  }

  // `validationMetadatas` é privado nos tipos; é só leitura, e só em teste.
  const guardado = getMetadataStorage() as unknown as {
    validationMetadatas: Map<unknown, ValidationMetadata[]>;
    getTargetValidatorConstraints: MetadataStorage['getTargetValidatorConstraints'];
  };
  const mensagens = new Set<string>();

  for (const [, metadados] of guardado.validationMetadatas) {
    for (const m of metadados) {
      if (m.message !== undefined || m.constraintCls === undefined) continue;

      for (const { instance } of guardado.getTargetValidatorConstraints(m.constraintCls)) {
        const modelo = instance.defaultMessage?.({
          constraints: m.constraints,
          each: m.each,
        } as never);
        if (modelo === undefined) continue;

        mensagens.add(
          modelo
            .replaceAll('$property', 'campo')
            .replace(/\$constraint(\d)/g, (_t, i: string) => {
              const c: unknown = m.constraints[Number(i) - 1];
              return Array.isArray(c) ? c.join(',') : String(c);
            }),
        );
      }
    }
  }

  return [...mensagens];
}

describe('erros de validação', () => {
  it('toda mensagem padrão usada pelos DTOs tem tradução', () => {
    const mensagens = mensagensPadraoEmUso();
    expect(mensagens.length).toBeGreaterThan(10);
    expect(mensagens.filter((m) => traduzirMensagem(m) === m)).toEqual([]);
  });

  it.each([
    ['titulo must be shorter than or equal to 200 characters', 'Deve ter no máximo 200 caracteres.'],
    ['segmentos must contain at least 1 elements', 'Deve ter ao menos 1 item.'],
    ['each value in anexosIds must be a UUID', 'Identificador inválido.'],
    ['property x should not exist', 'Campo não aceito.'],
    ['nivel must be one of the following values: A,B', 'Deve ser um destes valores: A, B.'],
  ])('traduz "%s"', (original, esperado) => {
    expect(traduzirMensagem(original)).toBe(esperado);
  });

  it('mantém a mensagem própria do DTO', () => {
    expect(traduzirMensagem('O título é obrigatório.')).toBe('O título é obrigatório.');
  });

  it('separa por campo, com caminho nos aninhados', () => {
    expect(
      errosPorCampo([
        { property: 'titulo', constraints: { isNotEmpty: 'O título é obrigatório.' } },
        {
          property: 'segmentos',
          children: [
            {
              property: '0',
              children: [{ property: 'serie', constraints: { isEnum: 'serie inválida.' } }],
            },
          ],
        },
      ]),
    ).toEqual({
      titulo: ['O título é obrigatório.'],
      'segmentos.0.serie': ['serie inválida.'],
    });
  });

  it('a exceção leva a lista e os campos', () => {
    const erro = erroDeValidacao([
      { property: 'corpo', constraints: { isString: 'corpo must be a string' } },
    ]);
    expect(erro.getResponse()).toEqual({
      message: ['Deve ser um texto.'],
      campos: { corpo: ['Deve ser um texto.'] },
    });
  });
});
