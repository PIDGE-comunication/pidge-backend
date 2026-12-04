/**
 * Seed do Pidge.
 *
 * Idempotente: toda escrita é `upsert` por chave natural (e-mail, sigla) ou por
 * id fixo, no caso dos comunicados. Rodar duas vezes não duplica nada.
 *
 *   pnpm exec prisma db seed  (a partir da raiz do repositório)
 */
import {
  NivelObrig,
  Papel,
  PrismaClient,
  Serie,
  StatusComunicado,
  Turno,
} from '@prisma/client';

import { gerarHashDeSenha } from '../src/auth/hash-de-senha';

const prisma = new PrismaClient();

// --- credenciais de desenvolvimento -----------------------------------------
// Valores conhecidos, para uso local. Nunca replicar em ambiente real.
const SENHA_GESTORES = 'Pidge@2026';
const SENHA_ALUNOS = 'Aluno@2026';

/** Ano letivo de todas as matrículas e comunicados do seed. */
const ANO_LETIVO = 2026;

// --- cursos ------------------------------------------------------------------
const CURSOS = [
  { nome: 'Desenvolvimento de Sistemas', sigla: 'DS' },
  { nome: 'Administração', sigla: 'ADM' },
  { nome: 'Enfermagem', sigla: 'ENF' },
] as const;

// --- gestores ----------------------------------------------------------------
const GESTORES = [
  {
    nome: 'Marina Alves',
    email: 'super.admin@pidge.local',
    papel: Papel.SUPER_ADMIN,
  },
  { nome: 'Carlos Beltrão', email: 'admin@pidge.local', papel: Papel.ADMIN },
  {
    nome: 'Grêmio Estudantil',
    email: 'gremio@pidge.local',
    papel: Papel.GREMIO,
  },
] as const;

// --- alunos ------------------------------------------------------------------
const PRIMEIROS_NOMES = [
  'Ana', 'Bruno', 'Camila', 'Diego', 'Eduarda', 'Felipe', 'Gabriela', 'Heitor',
  'Isabela', 'João', 'Karina', 'Lucas', 'Mariana', 'Nicolas', 'Olívia', 'Pedro',
  'Queila', 'Rafael', 'Sofia', 'Thiago', 'Ursula', 'Vitor', 'Wanda', 'Xavier',
  'Yasmin', 'Zeca', 'Alice', 'Bernardo', 'Clara', 'Daniel',
];

const SOBRENOMES = [
  'Silva', 'Santos', 'Oliveira', 'Souza', 'Pereira', 'Lima', 'Carvalho',
  'Ferreira', 'Rodrigues', 'Almeida',
];

const SERIES = [Serie.PRIMEIRO, Serie.SEGUNDO, Serie.TERCEIRO];
const TURNOS = [Turno.MANHA, Turno.TARDE];
const TOTAL_DE_ALUNOS = 30;

const UM_DIA = 24 * 60 * 60 * 1000;

/**
 * As datas abaixo foram escritas como se hoje fosse 07/09/2026; aqui andam em
 * dias inteiros até o hoje de verdade, mantendo hora e distância entre elas.
 * Com data fixa, a rotina de manutenção arquivaria tudo e o mural nasceria vazio.
 */
const DESLOCAMENTO =
  Math.floor((Date.now() - Date.parse('2026-09-07T00:00:00-03:00')) / UM_DIA) *
  UM_DIA;

const emTornoDeHoje = (data: string): Date =>
  new Date(Date.parse(data) + DESLOCAMENTO);

// --- comunicados -------------------------------------------------------------
// Ids fixos para que o seed seja idempotente (Comunicado não tem chave natural).
const ID_SIMULADO = '11111111-1111-4111-8111-111111111111';
const ID_FEIRA = '22222222-2222-4222-8222-222222222222';
const ID_CANTINA = '33333333-3333-4333-8333-333333333333';
const ID_TCC = '44444444-4444-4444-8444-444444444444';
const ID_REUNIAO_PAIS = '55555555-5555-4555-8555-555555555555';
const ID_PALESTRA = '66666666-6666-4666-8666-666666666666';

const PUBLICADO_EM = emTornoDeHoje('2026-08-15T09:00:00-03:00');

interface SegmentoDoSeed {
  cursoSigla: string | null;
  serie: Serie | null;
  turno: Turno | null;
}

interface ComunicadoDoSeed {
  id: string;
  titulo: string;
  corpo: string;
  emailDoAutor: string;
  nivel: NivelObrig;
  inicioExibicao: Date;
  fimExibicao: Date;
  inicioEvento: Date | null;
  fimEvento: Date | null;
  local: string | null;
  segmentos: SegmentoDoSeed[];
}

const COMUNICADOS: ComunicadoDoSeed[] = [
  {
    // OBRIGATORIO + escola inteira: um único segmento (null, null, null).
    id: ID_SIMULADO,
    titulo: 'Simulado ENEM',
    corpo:
      '## Simulado ENEM\n\nProva em formato oficial, com redação. ' +
      'Traga documento com foto e caneta preta.',
    emailDoAutor: 'admin@pidge.local',
    nivel: NivelObrig.OBRIGATORIO,
    inicioExibicao: emTornoDeHoje('2026-09-01T08:00:00-03:00'),
    fimExibicao: emTornoDeHoje('2026-09-12T23:59:00-03:00'),
    inicioEvento: emTornoDeHoje('2026-09-12T13:00:00-03:00'),
    fimEvento: emTornoDeHoje('2026-09-12T17:00:00-03:00'),
    local: 'Bloco C — salas 12 a 18',
    segmentos: [{ cursoSigla: null, serie: null, turno: null }],
  },
  {
    // OPCIONAL, dois cursos inteiros: um segmento por curso.
    id: ID_FEIRA,
    titulo: 'Feira de Profissões',
    corpo:
      '## Feira de Profissões\n\nEmpresas parceiras e egressos apresentam ' +
      'trajetórias de carreira. Participação livre.',
    emailDoAutor: 'gremio@pidge.local',
    nivel: NivelObrig.OPCIONAL,
    inicioExibicao: emTornoDeHoje('2026-09-05T08:00:00-03:00'),
    fimExibicao: emTornoDeHoje('2026-09-30T23:59:00-03:00'),
    inicioEvento: emTornoDeHoje('2026-09-26T09:00:00-03:00'),
    fimEvento: emTornoDeHoje('2026-09-26T16:00:00-03:00'),
    local: 'Ginásio poliesportivo',
    segmentos: [
      { cursoSigla: 'DS', serie: null, turno: null },
      { cursoSigla: 'ADM', serie: null, turno: null },
    ],
  },
  {
    // INFORMATIVO e sem evento: nunca entra na agenda nem em conflito.
    id: ID_CANTINA,
    titulo: 'Alteração no cardápio da cantina',
    corpo:
      '## Cardápio\n\nA partir de setembro a cantina passa a oferecer opção ' +
      'vegetariana diariamente.',
    emailDoAutor: 'admin@pidge.local',
    nivel: NivelObrig.INFORMATIVO,
    inicioExibicao: emTornoDeHoje('2026-08-20T07:00:00-03:00'),
    fimExibicao: emTornoDeHoje('2026-09-10T23:59:00-03:00'),
    inicioEvento: null,
    fimEvento: null,
    local: null,
    segmentos: [{ cursoSigla: null, serie: null, turno: Turno.MANHA }],
  },
  {
    id: ID_TCC,
    titulo: 'Entrega dos TCCs — 3º ano',
    corpo:
      '## Entrega dos TCCs\n\nDefesa perante banca. A ausência sem dispensa ' +
      'justificada reprova o componente.',
    emailDoAutor: 'admin@pidge.local',
    nivel: NivelObrig.OBRIGATORIO,
    inicioExibicao: emTornoDeHoje('2026-10-01T08:00:00-03:00'),
    fimExibicao: emTornoDeHoje('2026-11-20T23:59:00-03:00'),
    inicioEvento: emTornoDeHoje('2026-11-20T13:00:00-03:00'),
    fimEvento: emTornoDeHoje('2026-11-20T18:00:00-03:00'),
    local: 'Auditório',
    segmentos: [{ cursoSigla: null, serie: Serie.TERCEIRO, turno: null }],
  },

  // ---------------------------------------------------------------------------
  // ATENÇÃO: a sobreposição entre os dois comunicados abaixo é INTENCIONAL.
  //
  // Ambos atingem exatamente o mesmo público — (todos os cursos, TERCEIRO, TARDE)
  // — e seus eventos se cruzam daqui a sete dias, das 15h às 16h, uma hora de
  // sobreposição. Servem de fixture para a detecção de conflito da tarefa 7 da
  // ordem de implementação. Não "corrija" os horários.
  //
  // Nenhum outro par de comunicados do seed se sobrepõe.
  // ---------------------------------------------------------------------------
  {
    id: ID_REUNIAO_PAIS,
    titulo: 'Reunião de Pais — 3º ano tarde',
    corpo:
      '## Reunião de Pais\n\nBalanço do bimestre e orientações sobre o ' +
      'processo de vestibular.',
    emailDoAutor: 'admin@pidge.local',
    nivel: NivelObrig.OPCIONAL,
    inicioExibicao: emTornoDeHoje('2026-09-01T08:00:00-03:00'),
    fimExibicao: emTornoDeHoje('2026-09-14T23:59:00-03:00'),
    inicioEvento: emTornoDeHoje('2026-09-14T14:00:00-03:00'),
    fimEvento: emTornoDeHoje('2026-09-14T16:00:00-03:00'),
    local: 'Auditório',
    segmentos: [
      { cursoSigla: null, serie: Serie.TERCEIRO, turno: Turno.TARDE },
    ],
  },
  {
    id: ID_PALESTRA,
    titulo: 'Palestra sobre Vestibular — 3º ano tarde',
    corpo:
      '## Palestra sobre Vestibular\n\nConvidados de três universidades ' +
      'públicas falam sobre cronograma de inscrições.',
    emailDoAutor: 'gremio@pidge.local',
    nivel: NivelObrig.OBRIGATORIO,
    inicioExibicao: emTornoDeHoje('2026-09-02T08:00:00-03:00'),
    fimExibicao: emTornoDeHoje('2026-09-14T23:59:00-03:00'),
    inicioEvento: emTornoDeHoje('2026-09-14T15:00:00-03:00'),
    fimEvento: emTornoDeHoje('2026-09-14T17:00:00-03:00'),
    local: 'Bloco A — sala 05',
    segmentos: [
      { cursoSigla: null, serie: Serie.TERCEIRO, turno: Turno.TARDE },
    ],
  },
];

async function semearAnoLetivo(): Promise<void> {
  await prisma.anoLetivo.upsert({
    where: { ano: ANO_LETIVO },
    update: { corrente: true },
    create: {
      ano: ANO_LETIVO,
      inicioEm: new Date(`${ANO_LETIVO}-02-01T00:00:00-03:00`),
      fimEm: new Date(`${ANO_LETIVO}-12-20T23:59:59-03:00`),
      corrente: true,
    },
  });

  // Garante que só um ano fica corrente, invariante do AnosLetivosService.
  await prisma.anoLetivo.updateMany({
    where: { ano: { not: ANO_LETIVO } },
    data: { corrente: false },
  });
}

async function semearCursos(): Promise<Map<string, string>> {
  const porSigla = new Map<string, string>();

  for (const curso of CURSOS) {
    const registro = await prisma.curso.upsert({
      where: { sigla: curso.sigla },
      update: { nome: curso.nome, ativo: true },
      create: { nome: curso.nome, sigla: curso.sigla },
    });
    porSigla.set(curso.sigla, registro.id);
  }

  return porSigla;
}

async function semearGestores(): Promise<Map<string, string>> {
  const senhaHash = await gerarHashDeSenha(SENHA_GESTORES);
  const porEmail = new Map<string, string>();

  for (const gestor of GESTORES) {
    const registro = await prisma.usuario.upsert({
      where: { email: gestor.email },
      update: { nome: gestor.nome, papel: gestor.papel, ativo: true },
      create: {
        nome: gestor.nome,
        email: gestor.email,
        senhaHash,
        papel: gestor.papel,
        precisaTrocarSenha: false,
      },
    });
    porEmail.set(gestor.email, registro.id);
  }

  return porEmail;
}

async function semearAlunos(cursos: Map<string, string>): Promise<number> {
  // Um único hash reaproveitado: todos os alunos compartilham a senha padrão e
  // o seed fica rápido e estável entre execuções.
  const senhaHash = await gerarHashDeSenha(SENHA_ALUNOS);
  const siglas = CURSOS.map((curso) => curso.sigla);

  for (let indice = 0; indice < TOTAL_DE_ALUNOS; indice += 1) {
    const sigla = siglas[indice % siglas.length];
    const serie = SERIES[Math.floor(indice / siglas.length) % SERIES.length];
    const turno = TURNOS[indice % TURNOS.length];

    const cursoId = cursos.get(sigla);
    if (cursoId === undefined) {
      throw new Error(`Curso ${sigla} não foi semeado.`);
    }

    // RM tem 8 dígitos: o ano e um sequencial de 4 (20260001).
    const sequencial = String(indice + 1).padStart(4, '0');
    const matricula = `${ANO_LETIVO}${sequencial}`;
    const nome = `${PRIMEIROS_NOMES[indice % PRIMEIROS_NOMES.length]} ${
      SOBRENOMES[indice % SOBRENOMES.length]
    }`;

    // O primeiro aluno fica com a troca de senha pendente, para exercitar o
    // fluxo de primeiro acesso. Os demais entram direto.
    const precisaTrocarSenha = indice === 0;

    // Sem e-mail, como a escola de verdade: o aluno entra pela matrícula.
    const usuario = await prisma.usuario.upsert({
      where: { matricula },
      update: { nome, ativo: true },
      create: {
        nome,
        matricula,
        senhaHash,
        papel: Papel.ALUNO,
        precisaTrocarSenha,
      },
    });

    // A chave é (usuário, ano letivo): na virada de ano o aluno ganha uma
    // enturmação nova em vez de ter esta sobrescrita.
    await prisma.perfilAluno.upsert({
      where: {
        usuarioId_anoLetivo: { usuarioId: usuario.id, anoLetivo: ANO_LETIVO },
      },
      update: { cursoId, serie, turno },
      create: {
        usuarioId: usuario.id,
        anoLetivo: ANO_LETIVO,
        cursoId,
        serie,
        turno,
      },
    });
  }

  return TOTAL_DE_ALUNOS;
}

async function semearComunicados(
  autores: Map<string, string>,
  cursos: Map<string, string>,
): Promise<number> {
  for (const comunicado of COMUNICADOS) {
    const autorId = autores.get(comunicado.emailDoAutor);
    if (autorId === undefined) {
      throw new Error(`Autor ${comunicado.emailDoAutor} não foi semeado.`);
    }

    const dados = {
      titulo: comunicado.titulo,
      corpo: comunicado.corpo,
      autorId,
      nivel: comunicado.nivel,
      status: StatusComunicado.PUBLICADO,
      anoLetivo: ANO_LETIVO,
      inicioExibicao: comunicado.inicioExibicao,
      fimExibicao: comunicado.fimExibicao,
      inicioEvento: comunicado.inicioEvento,
      fimEvento: comunicado.fimEvento,
      local: comunicado.local,
      publicadoEm: PUBLICADO_EM,
    };

    // Segmentos não têm chave natural: recriá-los a cada execução é o que
    // mantém o seed idempotente sem duplicar linhas.
    await prisma.$transaction([
      prisma.comunicado.upsert({
        where: { id: comunicado.id },
        update: dados,
        create: { id: comunicado.id, ...dados },
      }),
      prisma.segmentoAlvo.deleteMany({
        where: { comunicadoId: comunicado.id },
      }),
      prisma.segmentoAlvo.createMany({
        data: comunicado.segmentos.map((segmento) => ({
          comunicadoId: comunicado.id,
          cursoId:
            segmento.cursoSigla === null
              ? null
              : (cursos.get(segmento.cursoSigla) ?? null),
          serie: segmento.serie,
          turno: segmento.turno,
        })),
      }),
    ]);
  }

  return COMUNICADOS.length;
}

async function main(): Promise<void> {
  await semearAnoLetivo();
  const cursos = await semearCursos();
  const gestores = await semearGestores();
  const totalDeAlunos = await semearAlunos(cursos);
  const totalDeComunicados = await semearComunicados(gestores, cursos);

  console.log('Seed concluído:');
  console.log(`  ano letivo:   ${ANO_LETIVO} (corrente)`);
  console.log(`  cursos:       ${cursos.size}`);
  console.log(`  gestores:     ${gestores.size} (senha ${SENHA_GESTORES})`);
  console.log(`  alunos:       ${totalDeAlunos} (senha ${SENHA_ALUNOS})`);
  console.log(`  comunicados:  ${totalDeComunicados}, todos PUBLICADO`);
  console.log('  sobreposição intencional: Reunião de Pais x Palestra sobre');
  console.log('  Vestibular, daqui a sete dias, das 15h às 16h, 3º ano tarde.');
}

main()
  .catch((erro: unknown) => {
    console.error(erro);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
