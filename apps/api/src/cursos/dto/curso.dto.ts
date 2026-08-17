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
