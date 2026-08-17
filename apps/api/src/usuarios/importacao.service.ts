import { Inject, Injectable } from '@nestjs/common';
import { Papel, Serie, Turno } from '@prisma/client';

import { ANO_LETIVO_MAXIMO, ANO_LETIVO_MINIMO } from './dto/usuario.dto';
import {
  LinhaBruta,
  PlanilhaInvalida as FalhaDeLeitura,
  PlanilhaService,
} from './planilha.service';
import { SenhaService } from '../auth/senha.service';
import { PlanilhaInvalida } from '../comum/erros/erros-adicionais';
import { ENTREGADOR_DE_CREDENCIAIS } from '../comum/entrega/entregador-de-credenciais';
import type { EntregadorDeCredenciais } from '../comum/entrega/entregador-de-credenciais';
import { PrismaService } from '../comum/prisma/prisma.service';

/** Colunas aceitas, já normalizadas. `curso` recebe a sigla, não o id. */
export const COLUNAS = [
  'nome',
  'email',
  'papel',
  'matricula',
  'curso',
  'serie',
  'turno',
  'anoletivo',
] as const;

/** Quantos hashes argon2 rodam em paralelo. */
const LOTE_DE_HASH = 8;

/** A linha 1 é o cabeçalho, então a primeira linha de dados é a 2. */
const PRIMEIRA_LINHA_DE_DADOS = 2;

export interface ErroDeLinha {
  linha: number;
  motivo: string;
}

/** Resposta de `POST /usuarios/importar` (§5.2). */
export interface ResultadoDaImportacao {
  criados: number;
  ignorados: number;
  erros: ErroDeLinha[];
}

interface LinhaValidada {
  linha: number;
  nome: string;
  email: string;
  papel: Papel;
  matricula?: string;
  anoLetivo?: number;
  cursoId?: string;
  serie?: Serie;
  turno?: Turno;
}

@Injectable()
export class ImportacaoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly planilhas: PlanilhaService,
    private readonly senhas: SenhaService,
    @Inject(ENTREGADOR_DE_CREDENCIAIS)
    private readonly entregador: EntregadorDeCredenciais,
  ) {}

  /** CSV modelo de `GET /usuarios/importar/modelo`. */
  gerarModelo(): string {
    const cabecalho = 'nome,email,papel,matricula,curso,serie,turno,anoLetivo';
    const exemplos = [
      'Ana Silva,ana.silva@escola.exemplo,ALUNO,2026101,DS,PRIMEIRO,MANHA,2026',
      'Bruno Souza,bruno.souza@escola.exemplo,ALUNO,2026102,ADM,TERCEIRO,TARDE,2026',
      'Carla Dias,carla.dias@escola.exemplo,ADMIN,,,,,',
    ];

    return [cabecalho, ...exemplos].join('\n');
  }

  /**
   * Importa em lote.
   *
   * Não roda tudo numa transação só: a §5.2 pede erro por linha, o que
   * pressupõe sucesso parcial. Linha que já existe conta como ignorada;
   * linha malformada vira erro e as demais seguem.
   */
  async importar(
    nomeDoArquivo: string,
    conteudo: Buffer,
  ): Promise<ResultadoDaImportacao> {
    let linhas: LinhaBruta[];

    try {
      linhas = await this.planilhas.ler(nomeDoArquivo, conteudo);
    } catch (erro: unknown) {
      // O PlanilhaService é agnóstico de HTTP; a tradução acontece aqui.
      if (erro instanceof FalhaDeLeitura) {
        throw new PlanilhaInvalida(erro.message);
      }
      throw erro;
    }

    if (linhas.length === 0) {
      throw new PlanilhaInvalida('A planilha não tem nenhuma linha de dados.');
    }

    const erros: ErroDeLinha[] = [];
    const validas: LinhaValidada[] = [];
    let ignorados = 0;

    const cursos = await this.cursosPorSigla();
    const emails = await this.emailsExistentes();
    const matriculas = await this.matriculasExistentes();

    linhas.forEach((bruta, indice) => {
      const linha = indice + PRIMEIRA_LINHA_DE_DADOS;

      try {
        const validada = this.validar(bruta, linha, cursos);

        // Já existir não é erro: reimportar a mesma planilha é idempotente.
        if (emails.has(validada.email)) {
          ignorados += 1;
          return;
        }

        if (validada.matricula !== undefined) {
          const chave = this.chaveDaMatricula(
            validada.matricula,
            validada.anoLetivo ?? 0,
          );

          if (matriculas.has(chave)) {
            erros.push({
              linha,
              motivo: `Matrícula ${validada.matricula} já está em uso no ano letivo de ${String(validada.anoLetivo)}.`,
            });
            return;
          }

          matriculas.add(chave);
        }

        // Registra já para pegar duplicidade dentro do próprio arquivo.
        emails.add(validada.email);
        validas.push(validada);
      } catch (erro: unknown) {
        erros.push({
          linha,
          motivo: erro instanceof Error ? erro.message : String(erro),
        });
      }
    });

    const criados = await this.criarEmLotes(validas, erros);

    return { criados, ignorados, erros: erros.sort((a, b) => a.linha - b.linha) };
  }

  private async criarEmLotes(
    validas: LinhaValidada[],
    erros: ErroDeLinha[],
  ): Promise<number> {
    let criados = 0;

    for (let i = 0; i < validas.length; i += LOTE_DE_HASH) {
      const lote = validas.slice(i, i + LOTE_DE_HASH);

      // argon2 é caro de propósito; sem paralelismo uma escola inteira levaria
      // minutos. O pool de threads do Node dá conta de um punhado por vez.
      const preparadas = await Promise.all(
        lote.map(async (item) => {
          const senhaProvisoria = this.senhas.gerarSenhaProvisoria();
          return {
            item,
            senhaProvisoria,
            senhaHash: await this.senhas.gerarHash(senhaProvisoria),
          };
        }),
      );

      for (const { item, senhaProvisoria, senhaHash } of preparadas) {
        try {
          const usuario = await this.prisma.usuario.create({
            data: {
              nome: item.nome,
              email: item.email,
              senhaHash,
              papel: item.papel,
              precisaTrocarSenha: true,
              perfisAluno:
                item.papel === Papel.ALUNO &&
                item.matricula !== undefined &&
                item.anoLetivo !== undefined &&
                item.cursoId !== undefined &&
                item.serie !== undefined &&
                item.turno !== undefined
                  ? {
                      create: {
                        matricula: item.matricula,
                        anoLetivo: item.anoLetivo,
                        cursoId: item.cursoId,
                        serie: item.serie,
                        turno: item.turno,
                      },
                    }
                  : undefined,
            },
            select: { id: true, nome: true, email: true },
          });

          await this.entregador.entregarSenhaProvisoria(
            { usuarioId: usuario.id, nome: usuario.nome, email: usuario.email },
            senhaProvisoria,
          );

          criados += 1;
        } catch (erro: unknown) {
          erros.push({
            linha: item.linha,
            motivo: `Falha ao gravar: ${erro instanceof Error ? erro.message : String(erro)}`,
          });
        }
      }
    }

    return criados;
  }

  private validar(
    bruta: LinhaBruta,
    linha: number,
    cursos: Map<string, string>,
  ): LinhaValidada {
    const nome = this.obrigatorio(bruta, 'nome');
    const email = this.obrigatorio(bruta, 'email').toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error(`E-mail inválido: "${email}".`);
    }

    const papelBruto = (bruta.papel ?? '').trim().toUpperCase();
    const papel = papelBruto.length === 0 ? Papel.ALUNO : papelBruto;

    if (!Object.values(Papel).includes(papel as Papel)) {
      throw new Error(
        `Papel inválido: "${papelBruto}". Use ${Object.values(Papel).join(', ')}.`,
      );
    }

    if (papel !== Papel.ALUNO) {
      return { linha, nome, email, papel: papel as Papel };
    }

    const matricula = this.obrigatorio(bruta, 'matricula');
    const sigla = this.obrigatorio(bruta, 'curso').toUpperCase();
    const cursoId = cursos.get(sigla);

    if (cursoId === undefined) {
      throw new Error(
        `Curso "${sigla}" não existe. Cadastre-o antes de importar.`,
      );
    }

    const serie = this.obrigatorio(bruta, 'serie').toUpperCase();
    if (!Object.values(Serie).includes(serie as Serie)) {
      throw new Error(
        `Série inválida: "${serie}". Use ${Object.values(Serie).join(', ')}.`,
      );
    }

    const turno = this.obrigatorio(bruta, 'turno').toUpperCase();
    if (!Object.values(Turno).includes(turno as Turno)) {
      throw new Error(
        `Turno inválido: "${turno}". Use ${Object.values(Turno).join(', ')}.`,
      );
    }

    const anoLetivo = Number(this.obrigatorio(bruta, 'anoletivo'));
    if (
      !Number.isInteger(anoLetivo) ||
      anoLetivo < ANO_LETIVO_MINIMO ||
      anoLetivo > ANO_LETIVO_MAXIMO
    ) {
      throw new Error(
        `Ano letivo inválido: "${bruta.anoletivo}". Informe um ano entre ${ANO_LETIVO_MINIMO} e ${ANO_LETIVO_MAXIMO}.`,
      );
    }

    return {
      linha,
      nome,
      email,
      papel: Papel.ALUNO,
      matricula,
      anoLetivo,
      cursoId,
      serie: serie as Serie,
      turno: turno as Turno,
    };
  }

  private obrigatorio(bruta: LinhaBruta, coluna: string): string {
    const valor = (bruta[coluna] ?? '').trim();

    if (valor.length === 0) {
      throw new Error(`Coluna "${coluna}" está vazia.`);
    }

    return valor;
  }

  private async cursosPorSigla(): Promise<Map<string, string>> {
    const cursos = await this.prisma.curso.findMany({
      select: { id: true, sigla: true },
    });

    return new Map(cursos.map((curso) => [curso.sigla.toUpperCase(), curso.id]));
  }

  private async emailsExistentes(): Promise<Set<string>> {
    const usuarios = await this.prisma.usuario.findMany({
      where: { deletadoEm: null },
      select: { email: true },
    });

    return new Set(usuarios.map((usuario) => usuario.email.toLowerCase()));
  }

  private async matriculasExistentes(): Promise<Set<string>> {
    const perfis = await this.prisma.perfilAluno.findMany({
      select: { matricula: true, anoLetivo: true },
    });

    return new Set(
      perfis.map((perfil) =>
        this.chaveDaMatricula(perfil.matricula, perfil.anoLetivo),
      ),
    );
  }

  private chaveDaMatricula(matricula: string, anoLetivo: number): string {
    return `${matricula}|${String(anoLetivo)}`;
  }
}
