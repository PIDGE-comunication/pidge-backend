import { IsNotEmpty, IsString, MinLength } from 'class-validator';

/** Tamanho mínimo da senha. A especificação não define política; ver pendências. */
export const TAMANHO_MINIMO_DA_SENHA = 8;

export class TrocarSenhaDto {
  @IsString()
  @IsNotEmpty({ message: 'A senha atual é obrigatória.' })
  senhaAtual!: string;

  @IsString()
  @MinLength(TAMANHO_MINIMO_DA_SENHA, {
    message: `A nova senha precisa ter ao menos ${TAMANHO_MINIMO_DA_SENHA} caracteres.`,
  })
  novaSenha!: string;
}
