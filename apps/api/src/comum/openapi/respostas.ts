import { applyDecorators, Type } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, getSchemaPath } from '@nestjs/swagger';

/**
 * `RespostaPaginada<T>` no OpenAPI. Genérico some em tempo de execução, então o
 * plugin do Swagger não tem como descobrir o `T` sozinho.
 */
export function RespondePaginado(
  item: Type<unknown>,
): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ApiExtraModels(item),
    ApiOkResponse({
      schema: {
        type: 'object',
        required: ['dados', 'meta'],
        properties: {
          dados: { type: 'array', items: { $ref: getSchemaPath(item) } },
          meta: {
            type: 'object',
            required: ['page', 'limite', 'total', 'totalPaginas'],
            properties: {
              page: { type: 'integer' },
              limite: { type: 'integer' },
              total: { type: 'integer' },
              totalPaginas: { type: 'integer' },
            },
          },
        },
      },
    }),
  );
}

/** Download: o corpo é o arquivo, não JSON. */
export function RespondeArquivo(
  ...tipos: string[]
): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ApiOkResponse({
      content: Object.fromEntries(
        tipos.map((tipo) => [tipo, { schema: { type: 'string', format: 'binary' } }]),
      ),
    }),
  );
}
