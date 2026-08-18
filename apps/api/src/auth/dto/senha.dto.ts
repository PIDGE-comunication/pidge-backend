import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

import { TAMANHO_MINIMO_DA_SENHA } from './trocar-senha.dto';

export class EsqueciSenhaDto {
  /** O mesmo do login: e-mail para a gestão, matrícula para o aluno. */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'Informe seu e-mail ou sua matrícula.' })
  @MaxLength(150)
  identificador!: string;
}

export class RedefinirSenhaDto {
  @IsString()
  @IsNotEmpty({ message: 'O token é obrigatório.' })
  token!: string;

  @IsString()
  @MinLength(TAMANHO_MINIMO_DA_SENHA, {
    message: `A nova senha precisa ter ao menos ${TAMANHO_MINIMO_DA_SENHA} caracteres.`,
  })
  novaSenha!: string;
}
