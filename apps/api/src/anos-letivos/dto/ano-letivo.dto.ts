import { Type } from 'class-transformer';
import { IsDate, IsInt, IsOptional, Max, Min } from 'class-validator';

import {
  ANO_LETIVO_MAXIMO,
  ANO_LETIVO_MINIMO,
} from '../../usuarios/dto/usuario.dto';

export class CriarAnoLetivoDto {
  @Type(() => Number)
  @IsInt()
  @Min(ANO_LETIVO_MINIMO)
  @Max(ANO_LETIVO_MAXIMO)
  ano!: number;

  @Type(() => Date)
  @IsDate({ message: 'Informe uma data ISO 8601 válida para o início.' })
  inicioEm!: Date;

  @Type(() => Date)
  @IsDate({ message: 'Informe uma data ISO 8601 válida para o fim.' })
  fimEm!: Date;
}

export class AtualizarAnoLetivoDto {
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  inicioEm?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  fimEm?: Date;
}
