import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

const aparar = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/**
 * `GET /cursos`. Sem filtro, só os ativos (§5.3). `incluirInativos=true` traz
 * também os desativados — o Super Admin precisa deles para reativar, e a
 * gestão para segmentar as turmas que ainda restam (decidido em 24/11/2026).
 */
export class ListarCursosDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value;
  })
  @IsBoolean({ message: 'incluirInativos deve ser true ou false.' })
  incluirInativos: boolean = false;
}

export class CriarCursoDto {
  @Transform(aparar)
  @IsString()
  @IsNotEmpty({ message: 'O nome do curso é obrigatório.' })
  @MaxLength(120)
  nome!: string;

  /** Sigla sempre em maiúsculas: é o que aparece na segmentação. */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @MinLength(2)
  @MaxLength(10)
  sigla!: string;
}

export class AtualizarCursoDto {
  @IsOptional()
  @Transform(aparar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nome?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @MinLength(2)
  @MaxLength(10)
  sigla?: string;

  @IsOptional()
  @IsBoolean()
  ativo?: boolean;
}
