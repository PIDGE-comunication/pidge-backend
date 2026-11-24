import { Inject, Injectable } from '@nestjs/common';
import { Papel, Serie, Turno } from '@prisma/client';

import { ANO_LETIVO_MAXIMO, ANO_LETIVO_MINIMO } from './dto/usuario.dto';
import {
  LinhaBruta,
  PlanilhaInvalida as FalhaDeLeitura,
  PlanilhaService,
} from './planilha.service';
import { randomUUID } from 'node:crypto';

import { FanOutService } from '../agenda/fan-out.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { SenhaService } from '../auth/senha.service';
import { PlanilhaInvalida } from '../comum/erros/erros-de-dominio';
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
  /** Opcional para aluno: o login dele é a matrícula. */
  email?: string;
  papel: Papel;
  matricula?: string;
  anoLetivo?: number;
  cursoId?: string;
  serie?: Serie;
  turno?: Turno;
}

/** Enturmação a criar para uma conta que já existe. */
interface MatriculaNova {
  linha: number;
  usuarioId: string;
  anoLetivo: number;
  cursoId: string;
  serie: Serie;
  turno: Turno;
}

/** `id: null` significa "conta que esta mesma importação vai criar". */
interface ContaExistente {
  id: string | null;
  papel: Papel;
  email: string | null;
  matricula: string | null;
}

/**
 * Como uma linha é reconhecida.
 *
 * O aluno é identificado pela matrícula, que é única na escola e é o login
 * dele; a gestão, pelo e-mail. Os dois mapas apontam para a mesma conta, e são
 * mutados durante a decisão para pegar duplicidade dentro do próprio arquivo.
 */
interface Indices {
  porEmail: Map<string, ContaExistente>;
  porMatricula: Map<string, ContaExistente>;
  anosMatriculados: Map<string, Set<number>>;
  /** Id → sigla dos cursos desativados, que não aceitam matrícula nova. */
  cursosInativos: Map<string, string>;
}

/** Campos de aluno já estreitados a partir de `LinhaValidada`. */
interface DadosDeAlunoValidados {
  matricula: string;
  anoLetivo: number;
  cursoId: string;
  serie: Serie;
  turno: Turno;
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
    private readonly fanOut: FanOutService,
    private readonly auditoria: AuditoriaService,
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
    atorId: string,
  ): Promise<ResultadoDaImportacao> {
    const linhas = await this.lerLinhas(nomeDoArquivo, conteudo);

    const cursos = await this.cursosPorSigla();
    const indices = await this.indexarContas();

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

      const veredito = this.decidir(validada, indices);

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

    // Um log por importação, e não um por conta: a planilha de uma escola
    // inteira viraria mil linhas de auditoria dizendo a mesma coisa. Fica
    // fora de transação porque a importação em si são várias, uma por lote.
    await this.auditoria.registrar({
      acao: 'USUARIOS_IMPORTADOS',
      entidade: 'ImportacaoDeUsuarios',
      // Não há linha no banco para a importação; o id só agrupa o evento.
      entidadeId: randomUUID(),
      atorId,
      depois: {
        arquivo: nomeDoArquivo,
        linhas: linhas.length,
        criados,
        matriculados,
        ignorados,
        erros: erros.length,
      },
    });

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
  private decidir(validada: LinhaValidada, indices: Indices): Veredito {
    return validada.papel === Papel.ALUNO
      ? this.decidirAluno(validada, indices)
      : this.decidirGestao(validada, indices);
  }

  /** Gestão é reconhecida pelo e-mail, que é o login dela. */
  private decidirGestao(
    validada: LinhaValidada,
    indices: Indices,
  ): Veredito {
    const email = validada.email;

    if (email === undefined) {
      return { tipo: 'erro', motivo: 'Conta de gestão precisa de e-mail.' };
    }

    if (indices.porEmail.has(email)) {
      // O import nunca troca papel nem dado de conta existente.
      return { tipo: 'ignorar' };
    }

    indices.porEmail.set(email, {
      id: null,
      papel: validada.papel,
      email,
      matricula: null,
    });

    return { tipo: 'criar-conta' };
  }

  /**
   * Aluno é reconhecido pela matrícula, não pelo e-mail: ela é única na escola,
   * é o login dele e muitos alunos não têm e-mail nenhum.
   */
  private decidirAluno(validada: LinhaValidada, indices: Indices): Veredito {
    const dados = this.dadosDeAluno(validada);

    // `validar` já garante estes campos para ALUNO. A checagem é para o tipo.
    if (dados === null) {
      return { tipo: 'ignorar' };
    }

    const conta = indices.porMatricula.get(dados.matricula);

    if (conta === undefined) {
      return (
        this.recusarCursoInativo(dados, indices) ??
        this.matricularContaNova(validada, dados, indices)
      );
    }

    // Conta que esta mesma importação está criando: a linha é repetida.
    if (conta.id === null) {
      return { tipo: 'ignorar' };
    }

    // O papel que decide é o da CONTA, não o da linha da planilha.
    if (conta.papel !== Papel.ALUNO) {
      return { tipo: 'ignorar' };
    }

    const anos = indices.anosMatriculados.get(conta.id) ?? new Set<number>();

    // Já matriculado naquele ano: nada a fazer.
    if (anos.has(dados.anoLetivo)) {
      return { tipo: 'ignorar' };
    }

    const recusa = this.recusarCursoInativo(dados, indices);
    if (recusa !== null) {
      return recusa;
    }

    anos.add(dados.anoLetivo);
    indices.anosMatriculados.set(conta.id, anos);

    return {
      tipo: 'criar-matricula',
      matricula: {
        linha: validada.linha,
        usuarioId: conta.id,
        anoLetivo: dados.anoLetivo,
        cursoId: dados.cursoId,
        serie: dados.serie,
        turno: dados.turno,
      },
    };
  }

  /**
   * Curso desativado não aceita matrícula nova (decidido em 24/11/2026). Só é
   * chamado quando a linha criaria matrícula: reimportar quem já está
   * matriculado num curso desativado continua dando "ignorado".
   */
  private recusarCursoInativo(
    dados: DadosDeAlunoValidados,
    indices: Indices,
  ): Veredito | null {
    const sigla = indices.cursosInativos.get(dados.cursoId);

    return sigla === undefined
      ? null
      : {
          tipo: 'erro',
          motivo: `O curso ${sigla} está desativado e não aceita matrícula nova.`,
        };
  }

  /**
   * Matrícula que o banco não conhece. Só vira conta nova se o e-mail da linha,
   * quando houver, também estiver livre — e-mail em uso com outra matrícula é
   * erro, e não uma troca silenciosa de login.
   */
  private matricularContaNova(
    validada: LinhaValidada,
    dados: DadosDeAlunoValidados,
    indices: Indices,
  ): Veredito {
    const email = validada.email;
    const doEmail = email === undefined ? undefined : indices.porEmail.get(email);

    if (doEmail !== undefined) {
      if (doEmail.papel !== Papel.ALUNO) {
        // Planilha marcando ALUNO no e-mail de um gestor não matricula ninguém.
        return { tipo: 'ignorar' };
      }

      return {
        tipo: 'erro',
        motivo:
          `O e-mail ${String(email)} já pertence à matrícula ` +
          `${doEmail.matricula ?? 'sem matrícula'}, e não a ${dados.matricula}.`,
      };
    }

    const nova: ContaExistente = {
      id: null,
      papel: Papel.ALUNO,
      email: email ?? null,
      matricula: dados.matricula,
    };

    indices.porMatricula.set(dados.matricula, nova);
    if (email !== undefined) {
      indices.porEmail.set(email, nova);
    }

    return { tipo: 'criar-conta' };
  }

  /** Estreita os campos de aluno de uma vez só, para o resto ler direto. */
  private dadosDeAluno(
    validada: LinhaValidada,
  ): DadosDeAlunoValidados | null {
    const { matricula, anoLetivo, cursoId, serie, turno } = validada;

    if (
      matricula === undefined ||
      anoLetivo === undefined ||
      cursoId === undefined ||
      serie === undefined ||
      turno === undefined
    ) {
      return null;
    }

    return { matricula, anoLetivo, cursoId, serie, turno };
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
            anoLetivo: nova.anoLetivo,
            cursoId: nova.cursoId,
            serie: nova.serie,
            turno: nova.turno,
          },
        });

        // Matrícula nova é público-alvo novo: §2.4.
        await this.fanOut.replicarObrigatoriosVigentes(
          nova.usuarioId,
          nova.anoLetivo,
        );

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
          const daEnturmacao = this.dadosDeAluno(item);

          const usuario = await this.prisma.usuario.create({
            data: {
              nome: item.nome,
              email: item.email ?? null,
              matricula: item.papel === Papel.ALUNO ? item.matricula : null,
              senhaHash,
              papel: item.papel,
              precisaTrocarSenha: true,
              perfisAluno:
                item.papel === Papel.ALUNO && daEnturmacao !== null
                  ? {
                      create: {
                        anoLetivo: daEnturmacao.anoLetivo,
                        cursoId: daEnturmacao.cursoId,
                        serie: daEnturmacao.serie,
                        turno: daEnturmacao.turno,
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

          if (item.papel === Papel.ALUNO && item.anoLetivo !== undefined) {
            await this.fanOut.replicarObrigatoriosVigentes(
              usuario.id,
              item.anoLetivo,
            );
          }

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

    const papelBruto = (bruta.papel ?? '').trim().toUpperCase();
    const papel = papelBruto.length === 0 ? Papel.ALUNO : papelBruto;

    if (!Object.values(Papel).includes(papel as Papel)) {
      throw new Error(
        `Papel inválido: "${papelBruto}". Use ${Object.values(Papel).join(', ')}.`,
      );
    }

    // E-mail é o login da gestão, então obrigatório para ela. Para o aluno é
    // opcional: a escola não tem caixa postal para dar a ele.
    const emailBruto = (bruta.email ?? '').trim().toLowerCase();
    const exigeEmail = papel !== Papel.ALUNO;

    if (emailBruto.length === 0 && exigeEmail) {
      throw new Error('Coluna "email" está vazia.');
    }

    const email = emailBruto.length === 0 ? undefined : emailBruto;

    if (email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error(`E-mail inválido: "${email}".`);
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

  /**
   * Carrega as contas em memória, indexadas pelos dois logins.
   *
   * Contas excluídas entram de propósito: a matrícula de quem saiu continua
   * dela, e reaproveitar o número daria a outra pessoa o login do antecessor.
   */
  private async indexarContas(): Promise<Indices> {
    const [usuarios, perfis, inativos] = await Promise.all([
      this.prisma.usuario.findMany({
        select: { id: true, email: true, matricula: true, papel: true },
      }),
      this.prisma.perfilAluno.findMany({
        select: { usuarioId: true, anoLetivo: true },
      }),
      this.prisma.curso.findMany({
        where: { ativo: false },
        select: { id: true, sigla: true },
      }),
    ]);

    const porEmail = new Map<string, ContaExistente>();
    const porMatricula = new Map<string, ContaExistente>();

    for (const usuario of usuarios) {
      const conta: ContaExistente = {
        id: usuario.id,
        papel: usuario.papel,
        email: usuario.email,
        matricula: usuario.matricula,
      };

      if (usuario.email !== null) {
        porEmail.set(usuario.email.toLowerCase(), conta);
      }
      if (usuario.matricula !== null) {
        porMatricula.set(usuario.matricula, conta);
      }
    }

    const anosMatriculados = new Map<string, Set<number>>();

    for (const perfil of perfis) {
      const anos = anosMatriculados.get(perfil.usuarioId) ?? new Set<number>();
      anos.add(perfil.anoLetivo);
      anosMatriculados.set(perfil.usuarioId, anos);
    }

    const cursosInativos = new Map(
      inativos.map((curso) => [curso.id, curso.sigla]),
    );

    return { porEmail, porMatricula, anosMatriculados, cursosInativos };
  }
}
