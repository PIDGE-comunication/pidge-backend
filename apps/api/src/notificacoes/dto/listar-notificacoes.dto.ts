import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';

import { PaginacaoDto } from '../../comum/paginacao/paginacao.dto';

/** Filtros de `GET /notificacoes` (§5.10). */
export class ListarNotificacoesDto extends PaginacaoDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value;
  })
  @IsBoolean()
  apenasNaoLidas: boolean = false;
}
