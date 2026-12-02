/**
 * Grava o contrato da API em docs/openapi.json, a partir do código.
 *
 *   pnpm openapi:gerar
 *
 * Roda sobre o build (`dist/`), porque quem lê os tipos é o plugin do Swagger,
 * em tempo de compilação. `preview` não instancia nada: não precisa de banco.
 *
 * Falha se alguma rota ficar sem formato de resposta — é o que acontece com
 * genérico, `interface` ou `import type` (ver comum/openapi/respostas.ts).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

import { AppModule } from './app.module';
import { CODIGOS_DE_ERRO } from './comum/erros/codigos-de-erro';

const DESTINO = join(__dirname, '..', '..', '..', 'docs', 'openapi.json');

const METODOS = ['get', 'post', 'patch', 'delete'] as const;

/** Formato de erro da §4. Fora da tabela 4.1, `codigo` é o nome do status HTTP. */
const ERRO = {
  type: 'object',
  required: ['statusCode', 'codigo', 'mensagem', 'detalhes', 'timestamp', 'caminho'],
  properties: {
    statusCode: { type: 'integer' },
    codigo: {
      type: 'string',
      description: `Tabela 4.1: ${Object.keys(CODIGOS_DE_ERRO).join(', ')}. Fora dela, o nome do status HTTP (BAD_REQUEST, UNAUTHORIZED…).`,
    },
    mensagem: { type: 'string' },
    detalhes: {
      type: 'object',
      nullable: true,
      additionalProperties: true,
      description: 'Em erro de validação, `campos` traz as mensagens por campo.',
    },
    timestamp: { type: 'string', format: 'date-time' },
    caminho: { type: 'string' },
  },
};

function operacoesDe(documento: OpenAPIObject) {
  return Object.entries(documento.paths).flatMap(([caminho, item]) =>
    METODOS.flatMap((metodo) => {
      const operacao = item[metodo];
      return operacao === undefined ? [] : [{ caminho, metodo, operacao }];
    }),
  );
}

/** Campo de entrada com valor padrão não é obrigatório para quem chama. */
function liberarCamposComPadrao(documento: OpenAPIObject): void {
  for (const [nome, esquema] of Object.entries(documento.components?.schemas ?? {})) {
    if (!nome.endsWith('Dto') || '$ref' in esquema) continue;

    const obrigatorios = esquema.required?.filter((campo) => {
      const propriedade = esquema.properties?.[campo];
      return propriedade === undefined || !('default' in propriedade);
    });
    if (obrigatorios?.length === 0) delete esquema.required;
    else if (obrigatorios !== undefined) esquema.required = obrigatorios;
  }

  for (const { operacao } of operacoesDe(documento)) {
    for (const parametro of operacao.parameters ?? []) {
      if ('$ref' in parametro || parametro.in !== 'query') continue;
      if (parametro.schema !== undefined && 'default' in parametro.schema) {
        parametro.required = false;
      }
    }
  }
}

function rotasSemFormato(documento: OpenAPIObject): string[] {
  return operacoesDe(documento)
    .filter(({ operacao }) =>
      Object.entries(operacao.responses).some(([status, resposta]) => {
        if (!['200', '201'].includes(status) || resposta === undefined || '$ref' in resposta) return false;
        const [conteudo] = Object.values(resposta.content ?? {});
        const esquema = conteudo?.schema;
        return (
          esquema === undefined ||
          (Object.keys(esquema).length === 1 &&
            'type' in esquema &&
            esquema.type === 'object')
        );
      }),
    )
    .map(({ metodo, caminho }) => `${metodo.toUpperCase()} ${caminho}`);
}

async function gerar(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    preview: true,
    logger: ['error'],
  });
  app.setGlobalPrefix('api/v1');

  const documento = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Pidge')
      .setVersion('1')
      .addBearerAuth()
      .addSecurityRequirements('bearer')
      .build(),
    { operationIdFactory: (controller, metodo) => `${controller}_${metodo}` },
  );

  documento.components = {
    ...documento.components,
    schemas: { ...documento.components?.schemas, RespostaDeErro: ERRO },
  };
  for (const { operacao } of operacoesDe(documento)) {
    operacao.responses.default = {
      description: 'Erro (§4).',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/RespostaDeErro' },
        },
      },
    };
  }
  liberarCamposComPadrao(documento);

  const falhas = rotasSemFormato(documento);
  if (falhas.length > 0) {
    throw new Error(`Rotas sem formato de resposta:\n  ${falhas.join('\n  ')}`);
  }

  writeFileSync(DESTINO, `${JSON.stringify(documento, null, 2)}\n`);
  console.log(`${DESTINO}: ${String(operacoesDe(documento).length)} rotas`);
}

gerar().catch((erro: unknown) => {
  console.error(erro);
  process.exit(1);
});
