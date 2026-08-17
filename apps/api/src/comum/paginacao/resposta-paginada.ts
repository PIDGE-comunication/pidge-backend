/** Envelope de listagem da seção 4 da especificação. */
export interface RespostaPaginada<T> {
  dados: T[];
  meta: {
    page: number;
    limite: number;
    total: number;
    totalPaginas: number;
  };
}

export function paginar<T>(
  dados: T[],
  total: number,
  page: number,
  limite: number,
): RespostaPaginada<T> {
  return {
    dados,
    meta: {
      page,
      limite,
      total,
      totalPaginas: total === 0 ? 0 : Math.ceil(total / limite),
    },
  };
}
