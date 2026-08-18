import { Papel, Serie, Turno } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

/** Faixa defensiva para o ano letivo — pega dedo trocado, não regra de negócio. */
export const ANO_LETIVO_MINIMO = 2000;
export const ANO_LETIVO_MAXIMO = 2100;

const aparar = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const minusculo = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** Campos de matrícula, exigidos quando `papel = ALUNO` (§5.2). */
class DadosDeAluno {
  @ValidateIf((dto: { papel: Papel }) => dto.papel === Papel.ALUNO)
  @Transform(aparar)
  @IsString()
  @IsNotEmpty({ message: 'A matrícula é obrigatória para alunos.' })
  @MaxLength(30)
  matricula?: string;

  @ValidateIf((dto: { papel: Papel }) => dto.papel === Papel.ALUNO)
  @IsUUID(undefined, { message: 'Informe um curso válido.' })
  cursoId?: string;

  @ValidateIf((dto: { papel: Papel }) => dto.papel === Papel.ALUNO)
  @IsEnum(Serie, { message: 'Série inválida.' })
  serie?: Serie;

  @ValidateIf((dto: { papel: Papel }) => dto.papel === Papel.ALUNO)
  @IsEnum(Turno, { message: 'Turno inválido.' })
  turno?: Turno;

  /**
   * Obrigatório e explícito: não existe regra de "ano letivo corrente" definida.
   * Ver docs/pendencias-tecnicas.md, item 4.
   */
  @ValidateIf((dto: { papel: Papel }) => dto.papel === Papel.ALUNO)
  @Type(() => Number)
  @IsInt()
  @Min(ANO_LETIVO_MINIMO)
  @Max(ANO_LETIVO_MAXIMO)
  anoLetivo?: number;
}

export class CriarUsuarioDto extends DadosDeAluno {
  @Transform(aparar)
  @IsString()
  @IsNotEmpty({ message: 'O nome é obrigatório.' })
  @MaxLength(150)
  nome!: string;

  /**
   * Login e contato da gestão, e por isso obrigatório para ela. Opcional para
   * aluno: a escola não tem caixa postal para dar a ele, e o login dele é a
   * matrícula. Quem tiver e-mail pode informar — vale como contato e como
   * segunda forma de entrar.
   */
  @ValidateIf(
    (dto: { papel: Papel; email?: unknown }) =>
      dto.papel !== Papel.ALUNO || dto.email !== undefined,
  )
  @Transform(minusculo)
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  email?: string;

  @IsEnum(Papel, { message: 'Papel inválido.' })
  papel!: Papel;
}

/** `PATCH /usuarios/:id` — nome, curso, série e turno (§5.2). */
export class AtualizarUsuarioDto {
  @IsOptional()
  @Transform(aparar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  nome?: string;

  @IsOptional()
  @IsUUID()
  cursoId?: string;

  @IsOptional()
  @IsEnum(Serie)
  serie?: Serie;

  @IsOptional()
  @IsEnum(Turno)
  turno?: Turno;
}

/** `PATCH /usuarios/:id/credenciais` — altera o login e derruba as sessões. */
export class AtualizarCredenciaisDto {
  @Transform(minusculo)
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  email!: string;
}

/** `PATCH /usuarios/:id/status`. */
export class AtualizarStatusDto {
  @IsBoolean()
  ativo!: boolean;
}
