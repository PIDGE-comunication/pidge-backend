import { Request } from 'express';

import { UsuarioAutenticado } from './tipos';

/** Requisição depois de passar pelo JwtAuthGuard. */
export interface RequisicaoAutenticada extends Request {
  usuario?: UsuarioAutenticado;
}
