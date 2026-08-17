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

/**
 * Resposta de `POST /usuarios/importar`.
 *
 * A §5.2 prevê `{ criados, ignorados, erros }`. `matriculados` foi acrescentado
 * porque o histórico de matrícula precisa de uma forma de avançar de ano: sem
 * ele, reimportar a escola em 2027 marcaria todos como ignorados e não criaria
 * matrícula nenhuma. Ver docs/pendencias-tecnicas.md, item 4b.
 */
export interface ResultadoDaImportacao {
  /** Contas novas. */
  criados: number;
  /** Contas que já existiam e ganharam matrícula no ano informado. */
  matriculados: number;
  /** Nada a fazer: a conta existe e já tem matrícula naquele ano. */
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

/** Matrícula a criar para uma conta que já existe. */
interface MatriculaNova {
  linha: number;
  usuarioId: string;
  matricula: string;
  anoLetivo: number;
  cursoId: string;
  serie: Serie;
  turno: Turno;
}

/** `id: null` significa "conta que esta mesma importação vai criar". */
interface ContaExistente {
  id: string | null;
  papel: Papel;
}

type Veredito =
  | { tipo: 'criar-conta' }
  | { tipo: 'criar-matricula'; matricula: MatriculaNova }
  | { tipo: 'ignorar' }
  | { tipo: 'erro'; motivo: string };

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
   * pressupõe sucesso parcial. Linha malformada vira erro e as demais seguem.
   *
   * Uma linha cai em um de quatro destinos: cria conta nova, cria matrícula para
   * conta que já existe (a virada de ano), é ignorada por não haver nada a
   * fazer, ou vira erro.
   */
  async importar(
    nomeDoArquivo: string,
    conteudo: Buffer,
  ): Promise<ResultadoDaImportacao> {
    const linhas = await this.lerLinhas(nomeDoArquivo, conteudo);

    const cursos = await this.cursosPorSigla();
    const contas = await this.contasPorEmail();
    const matriculasUsadas = await this.matriculasExistentes();
    const anosMatriculados = await this.anosMatriculadosPorUsuario();

    const erros: ErroDeLinha[] = [];
    const contasNovas: LinhaValidada[] = [];
    const matriculasNovas: MatriculaNova[] = [];
    let ignorados = 0;

    linhas.forEach((bruta, indice) => {
      const linha = indice + PRIMEIRA_LINHA_DE_DADOS;

      let validada: LinhaValidada;
      try {
        validada = this.validar(bruta, linha, cursos);
      } catch (erro: unknown) {
        erros.push({
          linha,
          motivo: erro instanceof Error ? erro.message : String(erro),
        });
        return;
      }

      const veredito = this.decidir(validada, {
        contas,
        matriculasUsadas,
        anosMatriculados,
      });

      switch (veredito.tipo) {
        case 'erro':
          erros.push({ linha, motivo: veredito.motivo });
          break;
        case 'ignorar':
          ignorados += 1;
          break;
        case 'criar-conta':
          contasNovas.push(validada);
          break;
        case 'criar-matricula':
          matriculasNovas.push(veredito.matricula);
          break;
      }
    });

    const criados = await this.criarContas(contasNovas, erros);
    const matriculados = await this.criarMatriculas(matriculasNovas, erros);

    return {
      criados,
      matriculados,
      ignorados,
      erros: erros.sort((a, b) => a.linha - b.linha),
    };
  }

  private async lerLinhas(
    nomeDoArquivo: string,
    conteudo: Buffer,
  ): Promise<LinhaBruta[]> {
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

    return linhas;
  }

  /**
   * O que fazer com uma linha já validada.
   *
   * Os índices recebidos são mutados de propósito: é o que faz a duplicidade
   * dentro do próprio arquivo ser detectada, não só contra o banco.
   */
  private decidir(
    validada: LinhaValidada,
    indices: {
      contas: Map<string, ContaExistente>;
      matriculasUsadas: Set<string>;
      anosMatriculados: Map<string, Set<number>>;
    },
  ): Veredito {
    const { contas, matriculasUsadas, anosMatriculados } = indices;
    const conta = contas.get(validada.email);

    // Conta nova.
    if (conta === undefined) {
      const conflito = this.conflitoDeMatricula(validada, matriculasUsadas);
      if (conflito !== null) {
        return { tipo: 'erro', motivo: conflito };
      }

      contas.set(validada.email, { id: null, papel: validada.papel });
      this.reservarMatricula(validada, matriculasUsadas);

      return { tipo: 'criar-conta' };
    }

    // Conta existente mas ainda sendo criada nesta mesma importação.
    if (conta.id === null) {
      return { tipo: 'ignorar' };
    }

    // O papel que decide é o da CONTA, não o da linha: uma planilha marcando
    // ALUNO no e-mail de um gestor não pode matricular o gestor. O import nunca
    // troca papel de conta existente.
    if (conta.papel !== Papel.ALUNO) {
      return { tipo: 'ignorar' };
    }

    if (
      validada.papel !== Papel.ALUNO ||
      validada.matricula === undefined ||
      validada.anoLetivo === undefined ||
      validada.cursoId === undefined ||
      validada.serie === undefined ||
      validada.turno === undefined
    ) {
      return { tipo: 'ignorar' };
    }

    // Aluno que já tem matrícula naquele ano: nada a fazer.
    const anos = anosMatriculados.get(conta.id) ?? new Set<number>();
    if (anos.has(validada.anoLetivo)) {
      return { tipo: 'ignorar' };
    }

    const conflito = this.conflitoDeMatricula(validada, matriculasUsadas);
    if (conflito !== null) {
      return { tipo: 'erro', motivo: conflito };
    }

    anos.add(validada.anoLetivo);
    anosMatriculados.set(conta.id, anos);
    this.reservarMatricula(validada, matriculasUsadas);

    return {
      tipo: 'criar-matricula',
      matricula: {
        linha: validada.linha,
        usuarioId: conta.id,
        matricula: validada.matricula,
        anoLetivo: validada.anoLetivo,
        cursoId: validada.cursoId,
        serie: validada.serie,
        turno: validada.turno,
      },
    };
  }

  private conflitoDeMatricula(
    validada: LinhaValidada,
    usadas: Set<string>,
  ): string | null {
    if (validada.matricula === undefined || validada.anoLetivo === undefined) {
      return null;
    }

    const chave = this.chaveDaMatricula(validada.matricula, validada.anoLetivo);

    return usadas.has(chave)
      ? `Matrícula ${validada.matricula} já está em uso no ano letivo de ${String(validada.anoLetivo)}.`
      : null;
  }

  private reservarMatricula(
    validada: LinhaValidada,
    usadas: Set<string>,
  ): void {
    if (validada.matricula !== undefined && validada.anoLetivo !== undefined) {
      usadas.add(
        this.chaveDaMatricula(validada.matricula, validada.anoLetivo),
      );
    }
  }

  private async criarMatriculas(
    novas: MatriculaNova[],
    erros: ErroDeLinha[],
  ): Promise<number> {
    let matriculados = 0;

    for (const nova of novas) {
      try {
        await this.prisma.perfilAluno.create({
          data: {
            usuarioId: nova.usuarioId,
            matricula: nova.matricula,
            anoLetivo: nova.anoLetivo,
            cursoId: nova.cursoId,
            serie: nova.serie,
            turno: nova.turno,
          },
        });
        matriculados += 1;
      } catch (erro: unknown) {
        erros.push({
          linha: nova.linha,
          motivo: `Falha ao matricular: ${erro instanceof Error ? erro.message : String(erro)}`,
        });
      }
    }

    return matriculados;
  }

  private async criarContas(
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

  private async contasPorEmail(): Promise<Map<string, ContaExistente>> {
    const usuarios = await this.prisma.usuario.findMany({
      where: { deletadoEm: null },
      select: { id: true, email: true, papel: true },
    });

    return new Map(
      usuarios.map((usuario) => [
        usuario.email.toLowerCase(),
        { id: usuario.id, papel: usuario.papel },
      ]),
    );
  }

  /** Em que anos letivos cada aluno já tem matrícula. */
  private async anosMatriculadosPorUsuario(): Promise<Map<string, Set<number>>> {
    const perfis = await this.prisma.perfilAluno.findMany({
      select: { usuarioId: true, anoLetivo: true },
    });

    const porUsuario = new Map<string, Set<number>>();

    for (const perfil of perfis) {
      const anos = porUsuario.get(perfil.usuarioId) ?? new Set<number>();
      anos.add(perfil.anoLetivo);
      porUsuario.set(perfil.usuarioId, anos);
    }

    return porUsuario;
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
