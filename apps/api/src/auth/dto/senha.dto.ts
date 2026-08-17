import { IsEmail, IsNotEmpty, IsString, MinLength } from 'class-validator';

import { TAMANHO_MINIMO_DA_SENHA } from './trocar-senha.dto';

export class EsqueciSenhaDto {
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  email!: string;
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
