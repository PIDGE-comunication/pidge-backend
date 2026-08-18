import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

/**
 * Corpo de `POST /auth/login` (§5.1).
 *
 * Um campo só para os dois logins: a gestão entra com e-mail e o aluno com a
 * matrícula. Quem tem `@` é tratado como e-mail; o resto, como matrícula.
 */
export class LoginDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'Informe seu e-mail ou sua matrícula.' })
  @MaxLength(150)
  identificador!: string;

  @IsString()
  @IsNotEmpty({ message: 'A senha é obrigatória.' })
  senha!: string;
}
