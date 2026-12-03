import { BadRequestException, ValidationError } from '@nestjs/common';

const caracteres = (n: string): string => (n === '1' ? 'caractere' : 'caracteres');
const itens = (n: string): string => (n === '1' ? 'item' : 'itens');

/**
 * As mensagens padrão do class-validator, em português. Sem o nome da
 * propriedade: o erro já vem separado por campo.
 */
const TRADUCOES: ReadonlyArray<readonly [RegExp, (...grupos: string[]) => string]> = [
  [/ must be a string$/, () => 'Deve ser um texto.'],
  [/ must be one of the following values: (.*)$/, (v) => `Deve ser um destes valores: ${v.split(',').map((s) => s.trim()).join(', ')}.`],
  [/ must be a boolean value$/, () => 'Deve ser verdadeiro ou falso.'],
  [/ must be shorter than or equal to (\d+) characters$/, (n) => `Deve ter no máximo ${n} ${caracteres(n)}.`],
  [/ must be longer than or equal to (\d+) characters$/, (n) => `Deve ter ao menos ${n} ${caracteres(n)}.`],
  [/ must not be greater than (.+)$/, (n) => `Deve ser no máximo ${n}.`],
  [/ must not be less than (.+)$/, (n) => `Deve ser no mínimo ${n}.`],
  [/ must be an integer number$/, () => 'Deve ser um número inteiro.'],
  [/ should not be empty$/, () => 'Não pode ficar vazio.'],
  [/ must be a UUID$/, () => 'Identificador inválido.'],
  [/ must be a Date instance$/, () => 'Deve ser uma data ISO 8601.'],
  [/ must be an array$/, () => 'Deve ser uma lista.'],
  [/ must contain at least (\d+) elements$/, (n) => `Deve ter ao menos ${n} ${itens(n)}.`],
  [/^property .+ should not exist$/, () => 'Campo não aceito.'],
  [/must be either object or array$/, () => 'Formato inválido.'],
];

/** Mensagem própria do DTO, já em português, passa como está. */
export function traduzirMensagem(mensagem: string): string {
  for (const [padrao, traduzir] of TRADUCOES) {
    const achado = padrao.exec(mensagem);
    if (achado !== null) {
      return traduzir(...achado.slice(1));
    }
  }

  return mensagem;
}

/** `segmentos.0.cursoId` → as mensagens daquele campo. */
export type ErrosPorCampo = Record<string, string[]>;

export function errosPorCampo(
  erros: readonly ValidationError[],
  prefixo = '',
): ErrosPorCampo {
  const campos: ErrosPorCampo = {};

  for (const erro of erros) {
    const caminho = `${prefixo}${erro.property}`;

    if (erro.constraints !== undefined) {
      campos[caminho] = Object.values(erro.constraints).map(traduzirMensagem);
    }
    Object.assign(campos, errosPorCampo(erro.children ?? [], `${caminho}.`));
  }

  return campos;
}

/** `exceptionFactory` do ValidationPipe. O filtro global monta a resposta. */
export function erroDeValidacao(erros: ValidationError[]): BadRequestException {
  const campos = errosPorCampo(erros);

  return new BadRequestException({ message: Object.values(campos).flat(), campos });
}
