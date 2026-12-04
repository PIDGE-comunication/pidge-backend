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
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

import { FORMATO_DA_MATRICULA, MENSAGEM_DA_MATRICULA } from '../matricula';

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
  @Matches(FORMATO_DA_MATRICULA, { message: MENSAGEM_DA_MATRICULA })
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

/**
 * `PATCH /usuarios/:id/credenciais` — altera o login e derruba as sessões.
 *
 * Desde 24/11/2026 troca também a matrícula — o login do aluno, para corrigir
 * erro de digitação da secretaria — e aceita `email: null` para tirar o
 * e-mail de um aluno. Pelo menos um dos dois precisa vir. As regras por papel
 * (matrícula só de aluno; gestão não fica sem e-mail) estão no service.
 */
export class AtualizarCredenciaisDto {
  /** `null` remove o e-mail; ausente não mexe nele. */
  @ValidateIf((dto: AtualizarCredenciaisDto) => dto.email !== null && dto.email !== undefined)
  @Transform(minusculo)
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  email?: string | null;

  // Validada quando vem — e também quando nenhum dos dois veio, para o 400
  // dizer o que falta.
  @ValidateIf(
    (dto: AtualizarCredenciaisDto) =>
      dto.matricula !== undefined || dto.email === undefined,
  )
  @Transform(aparar)
  @IsString({ message: 'Informe o e-mail, a matrícula ou os dois.' })
  @IsNotEmpty({ message: 'A matrícula não pode ser vazia.' })
  @Matches(FORMATO_DA_MATRICULA, { message: MENSAGEM_DA_MATRICULA })
  matricula?: string;
}

/** `PATCH /usuarios/:id/status`. */
export class AtualizarStatusDto {
  @IsBoolean()
  ativo!: boolean;
}
