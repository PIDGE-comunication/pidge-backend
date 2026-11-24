import ExcelJS from 'exceljs';
import { NivelObrig, Papel, Serie, Turno } from '@prisma/client';
import request from 'supertest';

import {
  Ambiente,
  autenticar,
  criarUsuario,
  limparDadosDeTeste,
  subirAplicacao,
} from './ambiente';

const COMUNICADOS = '/api/v1/comunicados';
const ANO = 2026;
const HORA = 3_600_000;
const ID_INEXISTENTE = '00000000-0000-4000-8000-000000000000';

const EMAIL_AUTOR = 'e2e.rel.autor@pidge.test';
const EMAIL_OUTRO = 'e2e.rel.outro@pidge.test';
const EMAIL_GREMIO = 'e2e.rel.gremio@pidge.test';
const EMAIL_SA = 'e2e.rel.sa@pidge.test';

const JUSTIFICATIVA = 'Consulta médica marcada há meses.';

const EM_EXIBICAO = {
  inicioExibicao: new Date(Date.now() - 24 * HORA).toISOString(),
  fimExibicao: new Date(Date.now() + 24 * HORA).toISOString(),
};

const EVENTO = {
  inicioEvento: new Date(Date.now() + 2 * HORA).toISOString(),
  fimEvento: new Date(Date.now() + 3 * HORA).toISOString(),
};

interface ParticipanteDaResposta {
  aluno: { id: string; nome: string; matricula: string | null; ativo: boolean };
  turma: { codigo: string; serie: string; turno: string } | null;
  status: string | null;
  justificativa: string | null;
  dispensadoEm: string | null;
  marcadoEm: string | null;
  lidoEm: string | null;
  noPublicoAtual: boolean;
}

interface PaginaDeParticipantes {
  dados: ParticipanteDaResposta[];
  meta: { page: number; limite: number; total: number; totalPaginas: number };
}

/** Lê o corpo como Buffer, para o XLSX não passar por decodificação de texto. */
function binario(
  resposta: unknown,
  pronto: (erro: Error | null, corpo: Buffer) => void,
): void {
  // Em runtime é o IncomingMessage do Node; os tipos do superagent não o dizem.
  const fluxo = resposta as NodeJS.ReadableStream & { setEncoding(e: string): void };
  fluxo.setEncoding('binary');
  let dados = '';
  fluxo.on('data', (pedaco: string) => {
    dados += pedaco;
  });
  fluxo.on('end', () => pronto(null, Buffer.from(dados, 'binary')));
}

describe('Relatórios de engajamento (e2e)', () => {
  let amb: Ambiente;
  let tokenAutor: string;
  let tokenOutro: string;
  let tokenGremio: string;
  let tokenSa: string;
  let cursoId: string;

  const alunos = {
    ana: { id: '', token: '', email: 'e2e.rel.ana@pidge.test', nome: 'Ana Teste' },
    bruno: { id: '', token: '', email: 'e2e.rel.bruno@pidge.test', nome: 'Bruno Teste' },
    caio: { id: '', token: '', email: 'e2e.rel.caio@pidge.test', nome: 'Caio Teste' },
  };

  beforeAll(async () => {
    amb = await subirAplicacao();
    await limparDadosDeTeste(amb.prisma);

    const curso = await amb.prisma.curso.create({
      data: { nome: 'E2E Curso Relatórios', sigla: 'ZZR' },
    });
    cursoId = curso.id;

    await criarUsuario(amb.prisma, EMAIL_AUTOR, Papel.ADMIN);
    await criarUsuario(amb.prisma, EMAIL_OUTRO, Papel.ADMIN);
    await criarUsuario(amb.prisma, EMAIL_GREMIO, Papel.GREMIO);
    await criarUsuario(amb.prisma, EMAIL_SA, Papel.SUPER_ADMIN);

    // Público: 3º ano tarde. Fora: um aluno do 1º ano manhã, do mesmo curso.
    let numero = 9101;
    for (const aluno of Object.values(alunos)) {
      aluno.id = await matricular(aluno.email, `ZZR${numero}`, Serie.TERCEIRO, Turno.TARDE);
      await amb.prisma.usuario.update({
        where: { id: aluno.id },
        data: { nome: aluno.nome },
      });
      aluno.token = await autenticar(amb.servidor, aluno.email);
      numero += 1;
    }
    await matricular('e2e.rel.fora@pidge.test', 'ZZR9199', Serie.PRIMEIRO, Turno.MANHA);

    tokenAutor = await autenticar(amb.servidor, EMAIL_AUTOR);
    tokenOutro = await autenticar(amb.servidor, EMAIL_OUTRO);
    tokenGremio = await autenticar(amb.servidor, EMAIL_GREMIO);
    tokenSa = await autenticar(amb.servidor, EMAIL_SA);
  });

  afterAll(async () => {
    await limparDadosDeTeste(amb.prisma);
    await amb.app.close();
  });

  afterEach(async () => {
    await amb.prisma.comunicado.deleteMany({
      where: { titulo: { startsWith: 'E2E ' } },
    });
    await amb.prisma.usuario.updateMany({
      where: { id: { in: Object.values(alunos).map((a) => a.id) } },
      data: { ativo: true },
    });
  });

  async function matricular(
    email: string,
    matricula: string,
    serie: Serie,
    turno: Turno,
  ): Promise<string> {
    const id = await criarUsuario(amb.prisma, email, Papel.ALUNO, matricula);
    await amb.prisma.perfilAluno.create({
      data: { usuarioId: id, anoLetivo: ANO, cursoId, serie, turno },
    });
    return id;
  }

  const como = (token: string, metodo: 'get' | 'post' | 'patch', caminho: string) =>
    request(amb.servidor)[metodo](caminho).set('Authorization', `Bearer ${token}`);

  /** Cria um comunicado para o 3º ano tarde; devolve o id. */
  async function criar(nivel: NivelObrig, titulo = 'E2E Relatório'): Promise<string> {
    const { body } = await como(tokenAutor, 'post', COMUNICADOS)
      .send({
        titulo,
        corpo: '## Conteúdo',
        nivel,
        ...EM_EXIBICAO,
        ...EVENTO,
        segmentos: [{ cursoId, serie: Serie.TERCEIRO, turno: Turno.TARDE }],
      })
      .expect(201);

    return (body as { id: string }).id;
  }

  /** Cria e publica, confirmando o conflito que outro teste tenha deixado. */
  async function publicar(nivel: NivelObrig, titulo?: string): Promise<string> {
    const id = await criar(nivel, titulo);
    const publicarCom = (confirmarConflitos: string[]) =>
      como(tokenAutor, 'post', `${COMUNICADOS}/${id}/publicar`).send({ confirmarConflitos });

    const primeira = await publicarCom([]);
    if (primeira.status === 409) {
      const { conflitos } = (
        primeira.body as { detalhes: { conflitos: { comunicadoId: string }[] } }
      ).detalhes;
      await publicarCom(conflitos.map((c) => c.comunicadoId)).expect(200);
    } else {
      expect(primeira.status).toBe(200);
    }

    return id;
  }

  async function dispensar(
    aluno: keyof typeof alunos,
    id: string,
    justificativa = JUSTIFICATIVA,
  ): Promise<void> {
    await como(alunos[aluno].token, 'post', `${COMUNICADOS}/${id}/dispensa`)
      .send({ justificativa })
      .expect(200);
  }

  async function ler(aluno: keyof typeof alunos, id: string): Promise<void> {
    await como(alunos[aluno].token, 'post', `${COMUNICADOS}/${id}/leitura`).expect(200);
  }

  async function participantes(
    id: string,
    consulta = '',
    token = tokenAutor,
  ): Promise<PaginaDeParticipantes> {
    const { body } = await como(token, 'get', `${COMUNICADOS}/${id}/participantes${consulta}`)
      .expect(200);
    return body as PaginaDeParticipantes;
  }

  const porNome = (pagina: PaginaDeParticipantes, nome: string) =>
    pagina.dados.find((p) => p.aluno.nome === nome);

  describe('acesso', () => {
    it('sem token é 401', async () => {
      await request(amb.servidor)
        .get(`${COMUNICADOS}/${ID_INEXISTENTE}/participantes`)
        .expect(401);
    });

    it('aluno não vê relatório nenhum: SEM_PERMISSAO', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO);

      for (const rota of ['participantes', 'participantes/exportar', 'metricas']) {
        const { body } = await como(alunos.ana.token, 'get', `${COMUNICADOS}/${id}/${rota}`)
          .expect(403);
        expect(body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
      }
    });

    it('gestor que não é o autor não vê a lista nominal: NAO_E_AUTOR', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO);

      for (const rota of ['participantes', 'participantes/exportar']) {
        const { body } = await como(tokenOutro, 'get', `${COMUNICADOS}/${id}/${rota}`)
          .expect(403);
        expect(body).toMatchObject({ codigo: 'NAO_E_AUTOR' });
      }
    });

    it('qualquer gestor vê as métricas, que não têm nome de ninguém', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO);

      await como(tokenOutro, 'get', `${COMUNICADOS}/${id}/metricas`).expect(200);
      await como(tokenGremio, 'get', `${COMUNICADOS}/${id}/metricas`).expect(200);
    });

    it('Super Admin vê a lista de qualquer comunicado', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO);

      const pagina = await participantes(id, '', tokenSa);
      expect(pagina.meta.total).toBe(3);
    });

    it('comunicado inexistente é COMUNICADO_NAO_ENCONTRADO', async () => {
      for (const rota of ['participantes', 'participantes/exportar', 'metricas']) {
        const { body } = await como(
          tokenAutor,
          'get',
          `${COMUNICADOS}/${ID_INEXISTENTE}/${rota}`,
        ).expect(404);
        expect(body).toMatchObject({ codigo: 'COMUNICADO_NAO_ENCONTRADO' });
      }
    });

    it('id que não é uuid é 400', async () => {
      await como(tokenAutor, 'get', `${COMUNICADOS}/abc/metricas`).expect(400);
    });

    it('rascunho não tem relatório: RELATORIO_INDISPONIVEL', async () => {
      const id = await criar(NivelObrig.OBRIGATORIO);

      for (const rota of ['participantes', 'participantes/exportar', 'metricas']) {
        const { body } = await como(tokenAutor, 'get', `${COMUNICADOS}/${id}/${rota}`)
          .expect(409);
        expect(body).toMatchObject({
          codigo: 'RELATORIO_INDISPONIVEL',
          detalhes: { status: 'RASCUNHO' },
        });
      }
    });

    it('arquivado continua tendo relatório: é histórico', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO);
      await como(tokenAutor, 'post', `${COMUNICADOS}/${id}/arquivar`).expect(200);

      const pagina = await participantes(id);
      expect(pagina.meta.total).toBe(3);
    });
  });

  describe('GET /comunicados/:id/participantes', () => {
    it('obrigatório: status, justificativa só de quem dispensou, leitura e turma', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO);
      await dispensar('ana', id);
      await ler('bruno', id);

      const pagina = await participantes(id);

      expect(pagina.meta).toEqual({ page: 1, limite: 20, total: 3, totalPaginas: 1 });
      // Padrão: nome em ordem alfabética. O aluno do 1º ano não entra.
      expect(pagina.dados.map((p) => p.aluno.nome)).toEqual([
        'Ana Teste',
        'Bruno Teste',
        'Caio Teste',
      ]);

      expect(porNome(pagina, 'Ana Teste')).toMatchObject({
        status: 'DISPENSADO',
        justificativa: JUSTIFICATIVA,
        noPublicoAtual: true,
        turma: { codigo: 'ZZR3T', serie: 'TERCEIRO', turno: 'TARDE' },
      });
      expect(porNome(pagina, 'Ana Teste')?.dispensadoEm).not.toBeNull();

      const bruno = porNome(pagina, 'Bruno Teste');
      expect(bruno).toMatchObject({ status: 'CONFIRMADO', justificativa: null });
      expect(bruno?.lidoEm).not.toBeNull();

      expect(porNome(pagina, 'Caio Teste')).toMatchObject({
        status: 'CONFIRMADO',
        lidoEm: null,
      });
    });

    it('opcional: só é CONFIRMADO quem marcou; quem só leu é NAO_MARCADO', async () => {
      const id = await publicar(NivelObrig.OPCIONAL);
      await como(alunos.bruno.token, 'post', `${COMUNICADOS}/${id}/agenda`).expect(200);
      await ler('caio', id);

      const pagina = await participantes(id);

      expect(porNome(pagina, 'Ana Teste')?.status).toBe('NAO_MARCADO');
      expect(porNome(pagina, 'Bruno Teste')?.status).toBe('CONFIRMADO');
      expect(porNome(pagina, 'Bruno Teste')?.marcadoEm).not.toBeNull();

      const caio = porNome(pagina, 'Caio Teste');
      expect(caio?.status).toBe('NAO_MARCADO');
      expect(caio?.lidoEm).not.toBeNull();
    });

    it('informativo: ninguém tem status, só leitura', async () => {
      const id = await publicar(NivelObrig.INFORMATIVO);
      await ler('ana', id);

      const pagina = await participantes(id);

      expect(pagina.dados.every((p) => p.status === null)).toBe(true);
      expect(porNome(pagina, 'Ana Teste')?.lidoEm).not.toBeNull();
    });

    it('filtra por status, leitura, turma e busca', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO);
      await dispensar('ana', id);
      await ler('bruno', id);

      const nomes = async (consulta: string) =>
        (await participantes(id, consulta)).dados.map((p) => p.aluno.nome);

      expect(await nomes('?status=DISPENSADO')).toEqual(['Ana Teste']);
      expect(await nomes('?lido=true')).toEqual(['Bruno Teste']);
      expect(await nomes('?lido=false')).toEqual(['Ana Teste', 'Caio Teste']);
      expect(await nomes('?busca=CAIO')).toEqual(['Caio Teste']);
      expect(await nomes('?busca=ZZR9102')).toEqual(['Bruno Teste']);
      expect(await nomes(`?cursoId=${cursoId}&serie=TERCEIRO&turno=TARDE`)).toHaveLength(3);
      expect(await nomes('?serie=PRIMEIRO')).toEqual([]);
    });

    it('filtro inválido é 400', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO);

      await como(tokenAutor, 'get', `${COMUNICADOS}/${id}/participantes?status=LIDO`).expect(400);
      await como(tokenAutor, 'get', `${COMUNICADOS}/${id}/participantes?lido=talvez`).expect(400);
      await como(tokenAutor, 'get', `${COMUNICADOS}/${id}/participantes?ordenarPor=email`).expect(
        400,
      );
    });

    it('pagina e ordena', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO);

      const primeira = await participantes(id, '?limite=2');
      expect(primeira.meta).toEqual({ page: 1, limite: 2, total: 3, totalPaginas: 2 });
      expect(primeira.dados).toHaveLength(2);

      const segunda = await participantes(id, '?limite=2&page=2');
      expect(segunda.dados.map((p) => p.aluno.nome)).toEqual(['Caio Teste']);

      const desc = await participantes(id, '?ordem=desc');
      expect(desc.dados.map((p) => p.aluno.nome)).toEqual([
        'Caio Teste',
        'Bruno Teste',
        'Ana Teste',
      ]);
    });

    it('quem saiu do público e deixou dispensa continua na lista, fora das métricas', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO);
      await dispensar('ana', id);
      // Caio só tem o item automático: não fez nada, então sai de vez.
      await amb.prisma.usuario.updateMany({
        where: { id: { in: [alunos.ana.id, alunos.caio.id] } },
        data: { ativo: false },
      });

      const pagina = await participantes(id);

      expect(pagina.dados.map((p) => p.aluno.nome)).toEqual(['Ana Teste', 'Bruno Teste']);
      expect(porNome(pagina, 'Ana Teste')).toMatchObject({
        noPublicoAtual: false,
        status: 'DISPENSADO',
        justificativa: JUSTIFICATIVA,
        aluno: { ativo: false },
        turma: { codigo: 'ZZR3T' },
      });

      const { body } = await como(tokenAutor, 'get', `${COMUNICADOS}/${id}/metricas`).expect(200);
      expect(body).toMatchObject({ alcance: 1, dispensados: 0 });
    });
  });

  describe('GET /comunicados/:id/metricas', () => {
    it('conta o público atual e quebra por turma', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO);
      await dispensar('ana', id);
      await ler('bruno', id);

      const { body } = await como(tokenAutor, 'get', `${COMUNICADOS}/${id}/metricas`).expect(200);

      expect(body).toEqual({
        comunicadoId: id,
        nivel: 'OBRIGATORIO',
        status: 'PUBLICADO',
        alcance: 3,
        confirmados: 2,
        dispensados: 1,
        naoMarcados: 0,
        lidos: 1,
        taxaLeitura: 0.3333,
        quebraPorTurma: [
          {
            turma: {
              codigo: 'ZZR3T',
              cursoId,
              curso: { id: cursoId, nome: 'E2E Curso Relatórios', sigla: 'ZZR' },
              serie: 'TERCEIRO',
              turno: 'TARDE',
            },
            alcance: 3,
            confirmados: 2,
            dispensados: 1,
            naoMarcados: 0,
            lidos: 1,
            taxaLeitura: 0.3333,
          },
        ],
      });
    });

    it('opcional conta quem não marcou', async () => {
      const id = await publicar(NivelObrig.OPCIONAL);
      await como(alunos.bruno.token, 'post', `${COMUNICADOS}/${id}/agenda`).expect(200);

      const { body } = await como(tokenAutor, 'get', `${COMUNICADOS}/${id}/metricas`).expect(200);

      expect(body).toMatchObject({ alcance: 3, confirmados: 1, naoMarcados: 2, lidos: 0 });
    });
  });

  describe('GET /comunicados/:id/participantes/exportar', () => {
    it('CSV: BOM, separador ;, a lista inteira com justificativa', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO, 'E2E Exportação CSV');
      await dispensar('ana', id);

      const resposta = await como(
        tokenAutor,
        'get',
        `${COMUNICADOS}/${id}/participantes/exportar?formato=csv`,
      ).expect(200);

      expect(resposta.headers['content-type']).toMatch(/^text\/csv/);
      expect(resposta.headers['cache-control']).toBe('private, no-store');
      expect(resposta.headers['content-disposition']).toContain(
        'attachment; filename="participantes-e2e-exportacao-csv.csv"',
      );

      const texto = resposta.text;
      expect(texto.startsWith('﻿')).toBe(true);

      const linhas = texto.replace('﻿', '').trim().split('\r\n');
      expect(linhas[0]).toBe(
        'Matrícula;Nome;Turma;Status;Lido em;Marcado em;Dispensado em;Justificativa;No público atual;Conta ativa',
      );
      expect(linhas).toHaveLength(4);
      expect(linhas[1]).toMatch(/^ZZR9101;Ana Teste;ZZR3T;Dispensado;/);
      expect(linhas[1]).toContain(JUSTIFICATIVA);
    });

    it('XLSX é o padrão e abre como planilha', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO);

      const resposta = await como(
        tokenAutor,
        'get',
        `${COMUNICADOS}/${id}/participantes/exportar`,
      )
        .buffer(true)
        .parse(binario)
        .expect(200);

      expect(resposta.headers['content-type']).toBe(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );

      const pasta = new ExcelJS.Workbook();
      type BufferDoExcelJs = Parameters<typeof pasta.xlsx.load>[0];
      await pasta.xlsx.load(resposta.body as unknown as BufferDoExcelJs);
      const aba = pasta.getWorksheet('Participantes');

      expect(aba?.rowCount).toBe(4);
      expect(aba?.getRow(2).getCell(2).value).toBe('Ana Teste');
    });

    it('aplica os mesmos filtros da lista', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO);
      await dispensar('ana', id);

      const { text } = await como(
        tokenAutor,
        'get',
        `${COMUNICADOS}/${id}/participantes/exportar?formato=csv&status=DISPENSADO`,
      ).expect(200);

      expect(text.trim().split('\r\n')).toHaveLength(2);
    });

    it('neutraliza fórmula escrita pelo aluno na justificativa', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO);
      await dispensar('ana', id, '=HYPERLINK("http://exemplo.invalid","clique")');

      const { text } = await como(
        tokenAutor,
        'get',
        `${COMUNICADOS}/${id}/participantes/exportar?formato=csv`,
      ).expect(200);

      expect(text).toContain(`"'=HYPERLINK(""http://exemplo.invalid"",""clique"")"`);
    });

    it('grava PARTICIPANTES_EXPORTADOS no log, sem o conteúdo', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO);
      await dispensar('ana', id);

      await como(
        tokenAutor,
        'get',
        `${COMUNICADOS}/${id}/participantes/exportar?formato=csv&lido=false`,
      ).expect(200);

      const log = await amb.prisma.logAuditoria.findFirst({
        where: { acao: 'PARTICIPANTES_EXPORTADOS', entidadeId: id },
        include: { ator: { select: { email: true } } },
      });

      expect(log).toMatchObject({
        entidade: 'Comunicado',
        ator: { email: EMAIL_AUTOR },
        payloadDepois: { formato: 'csv', linhas: 3, filtros: { lido: false } },
      });
      expect(JSON.stringify(log)).not.toContain(JUSTIFICATIVA);

      // E aparece em GET /auditoria, filtrável pela ação.
      const { body } = await como(
        tokenSa,
        'get',
        '/api/v1/auditoria?acao=PARTICIPANTES_EXPORTADOS',
      ).expect(200);
      expect(
        (body as { dados: { entidadeId: string }[] }).dados.some((l) => l.entidadeId === id),
      ).toBe(true);
    });

    it('formato desconhecido é 400', async () => {
      const id = await publicar(NivelObrig.OBRIGATORIO);

      await como(
        tokenAutor,
        'get',
        `${COMUNICADOS}/${id}/participantes/exportar?formato=pdf`,
      ).expect(400);
    });
  });
});
