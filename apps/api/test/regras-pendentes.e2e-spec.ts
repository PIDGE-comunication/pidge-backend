import { NivelObrig, Papel, Serie, StatusComunicado, Turno } from '@prisma/client';
import request from 'supertest';

import {
  Ambiente,
  autenticar,
  criarUsuario,
  limparDadosDeTeste,
  subirAplicacao,
  SENHA_DE_TESTE,
} from './ambiente';
import { ManutencaoService } from '../src/manutencao/manutencao.service';

const API = '/api/v1';
const COMUNICADOS = `${API}/comunicados`;
const ANO = 2026;
const HORA = 3_600_000;
const DIA = 24 * HORA;

const EMAIL_SA = 'e2e.reg.sa@pidge.test';
const EMAIL_AUTOR = 'e2e.reg.autor@pidge.test';

const JUSTIFICATIVA = 'Viagem com a família já marcada.';

const EM_EXIBICAO = {
  inicioExibicao: new Date(Date.now() - DIA).toISOString(),
  fimExibicao: new Date(Date.now() + 2 * DIA).toISOString(),
};

function evento(emHoras: number): { inicioEvento: string; fimEvento: string } {
  return {
    inicioEvento: new Date(Date.now() + emHoras * HORA).toISOString(),
    fimEvento: new Date(Date.now() + (emHoras + 1) * HORA).toISOString(),
  };
}

interface Aluno {
  id: string;
  token: string;
  email: string;
}

describe('Regras pendentes da tarefa 11 (e2e)', () => {
  let amb: Ambiente;
  let tokenSa: string;
  let tokenAutor: string;
  let saId: string;
  let cursoId: string;
  let numero = 9300;

  beforeAll(async () => {
    amb = await subirAplicacao();
    await limparDadosDeTeste(amb.prisma);

    const curso = await amb.prisma.curso.create({
      data: { nome: 'E2E Curso Regras', sigla: 'ZZT' },
    });
    cursoId = curso.id;

    saId = await criarUsuario(amb.prisma, EMAIL_SA, Papel.SUPER_ADMIN);
    await criarUsuario(amb.prisma, EMAIL_AUTOR, Papel.ADMIN);
    tokenSa = await autenticar(amb.servidor, EMAIL_SA);
    tokenAutor = await autenticar(amb.servidor, EMAIL_AUTOR);
  });

  afterAll(async () => {
    await limparDadosDeTeste(amb.prisma);
    await amb.app.close();
  });

  afterEach(async () => {
    await amb.prisma.comunicado.deleteMany({
      where: { titulo: { startsWith: 'E2E ' } },
    });
  });

  const como = (token: string, metodo: 'get' | 'post' | 'patch' | 'delete', caminho: string) =>
    request(amb.servidor)[metodo](caminho).set('Authorization', `Bearer ${token}`);

  /** Aluno novo, matriculado direto no banco, já logado. */
  async function novoAluno(
    serie: Serie = Serie.TERCEIRO,
    turno: Turno = Turno.TARDE,
    curso = cursoId,
  ): Promise<Aluno> {
    numero += 1;
    const email = `e2e.reg.aluno${numero}@pidge.test`;
    const id = await criarUsuario(amb.prisma, email, Papel.ALUNO, `9999${numero}`);
    await amb.prisma.perfilAluno.create({
      data: { usuarioId: id, anoLetivo: ANO, cursoId: curso, serie, turno },
    });
    return { id, email, token: await autenticar(amb.servidor, email) };
  }

  /** Cria e publica para o 3º ano tarde, confirmando conflito se houver. */
  async function publicar(extra: Record<string, unknown> = {}): Promise<string> {
    const { body } = await como(tokenAutor, 'post', COMUNICADOS)
      .send({
        titulo: 'E2E Regra',
        corpo: '## Corpo',
        nivel: NivelObrig.OBRIGATORIO,
        ...EM_EXIBICAO,
        ...evento(4),
        segmentos: [{ cursoId, serie: Serie.TERCEIRO, turno: Turno.TARDE }],
        ...extra,
      })
      .expect(201);
    const id = (body as { id: string }).id;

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

  const item = (alunoId: string, comunicadoId: string) =>
    amb.prisma.itemAgenda.findUnique({
      where: { alunoId_comunicadoId: { alunoId, comunicadoId } },
    });

  /** Com `entidadeId`, ignora os avisos dos obrigatórios vigentes do seed. */
  const notificacoesDe = (usuarioId: string, tipo: string, entidadeId?: string) =>
    amb.prisma.notificacao.findMany({ where: { usuarioId, tipo, entidadeId } });

  describe('fan-out nunca apaga o que o aluno fez (§5.8.3)', () => {
    it('transferência: o vigente dispensado sai da agenda mas guarda a justificativa', async () => {
      const aluno = await novoAluno();
      const id = await publicar();
      await como(aluno.token, 'post', `${COMUNICADOS}/${id}/dispensa`)
        .send({ justificativa: JUSTIFICATIVA })
        .expect(200);

      await como(tokenSa, 'patch', `${API}/usuarios/${aluno.id}`)
        .send({ serie: Serie.PRIMEIRO, turno: Turno.MANHA })
        .expect(200);

      expect(await item(aluno.id, id)).toMatchObject({
        automatico: false,
        marcadoEm: null,
        status: 'DISPENSADO',
        justificativa: JUSTIFICATIVA,
      });
    });

    it('transferência: o vigente sem interação é apagado', async () => {
      const aluno = await novoAluno();
      const id = await publicar();

      await como(tokenSa, 'patch', `${API}/usuarios/${aluno.id}`)
        .send({ serie: Serie.PRIMEIRO })
        .expect(200);

      expect(await item(aluno.id, id)).toBeNull();
    });

    it('transferência: comunicado com exibição encerrada é histórico e não é tocado', async () => {
      const aluno = await novoAluno();
      const id = await publicar();
      // Leva o comunicado para o passado, como se a exibição tivesse acabado.
      await amb.prisma.comunicado.update({
        where: { id },
        data: {
          inicioExibicao: new Date(Date.now() - 10 * DIA),
          fimExibicao: new Date(Date.now() - DIA),
          inicioEvento: new Date(Date.now() - 2 * DIA),
          fimEvento: new Date(Date.now() - 2 * DIA + HORA),
        },
      });

      await como(tokenSa, 'patch', `${API}/usuarios/${aluno.id}`)
        .send({ turno: Turno.NOITE })
        .expect(200);

      expect(await item(aluno.id, id)).toMatchObject({ automatico: true });
    });

    it('obrigatório que vira opcional: quem leu fica com o registro, fora da agenda', async () => {
      const aluno = await novoAluno();
      const id = await publicar();
      await como(aluno.token, 'post', `${COMUNICADOS}/${id}/leitura`).expect(200);

      await como(tokenAutor, 'patch', `${COMUNICADOS}/${id}`)
        .send({ nivel: NivelObrig.OPCIONAL })
        .expect(200);

      const registro = await item(aluno.id, id);
      expect(registro).toMatchObject({ automatico: false, marcadoEm: null });
      expect(registro?.lidoEm).not.toBeNull();
    });
  });

  describe('quem chega depois ganha o obrigatório e é avisado (§5.10.1)', () => {
    it('reativação repõe a agenda e avisa', async () => {
      const aluno = await novoAluno();
      await amb.prisma.usuario.update({ where: { id: aluno.id }, data: { ativo: false } });
      const id = await publicar();
      expect(await item(aluno.id, id)).toBeNull();

      await como(tokenSa, 'patch', `${API}/usuarios/${aluno.id}/status`)
        .send({ ativo: true })
        .expect(200);

      expect(await item(aluno.id, id)).toMatchObject({ automatico: true });
      expect(await notificacoesDe(aluno.id, 'COMUNICADO_OBRIGATORIO', id)).toEqual([
        expect.objectContaining({ entidade: 'Comunicado', entidadeId: id }),
      ]);
    });

    it('matrícula nova recebe o obrigatório vigente e é avisada', async () => {
      const id = await publicar();

      const { body } = await como(tokenSa, 'post', `${API}/usuarios`)
        .send({
          nome: 'E2E Aluno Novo',
          papel: Papel.ALUNO,
          matricula: '99996100',
          cursoId,
          serie: Serie.TERCEIRO,
          turno: Turno.TARDE,
          anoLetivo: ANO,
        })
        .expect(201);
      const novoId = (body as { usuario: { id: string } }).usuario.id;

      expect(await item(novoId, id)).toMatchObject({ automatico: true });
      expect(await notificacoesDe(novoId, 'COMUNICADO_OBRIGATORIO', id)).toHaveLength(1);
    });

    it('evento que já terminou não gera aviso', async () => {
      const aluno = await novoAluno();
      await amb.prisma.usuario.update({ where: { id: aluno.id }, data: { ativo: false } });
      const id = await publicar();
      await amb.prisma.comunicado.update({
        where: { id },
        data: {
          inicioEvento: new Date(Date.now() - 2 * HORA),
          fimEvento: new Date(Date.now() - HORA),
        },
      });

      await como(tokenSa, 'patch', `${API}/usuarios/${aluno.id}/status`)
        .send({ ativo: true })
        .expect(200);

      expect(await item(aluno.id, id)).not.toBeNull();
      expect(await notificacoesDe(aluno.id, 'COMUNICADO_OBRIGATORIO', id)).toHaveLength(0);
    });
  });

  describe('editar um publicado (§5.10.1 e §5.11.1)', () => {
    it('mudar o horário avisa quem vai, não quem dispensou, e vai para o log só com o que mudou', async () => {
      const vai = await novoAluno();
      const dispensou = await novoAluno();
      const id = await publicar();
      await como(dispensou.token, 'post', `${COMUNICADOS}/${id}/dispensa`)
        .send({ justificativa: JUSTIFICATIVA })
        .expect(200);

      const novoHorario = evento(6);
      await como(tokenAutor, 'patch', `${COMUNICADOS}/${id}`)
        .send({ ...novoHorario, corpo: '## Corpo novo' })
        .expect(200);

      expect(await notificacoesDe(vai.id, 'EVENTO_ALTERADO')).toEqual([
        expect.objectContaining({
          entidade: 'Comunicado',
          entidadeId: id,
          linkRelativo: `/comunicados/${id}`,
        }),
      ]);
      expect(await notificacoesDe(dispensou.id, 'EVENTO_ALTERADO')).toHaveLength(0);

      const log = await amb.prisma.logAuditoria.findFirst({
        where: { acao: 'COMUNICADO_EDITADO', entidadeId: id },
      });
      expect(log?.payloadDepois).toEqual({
        inicioEvento: novoHorario.inicioEvento,
        fimEvento: novoHorario.fimEvento,
        corpoAlterado: true,
      });
      expect(Object.keys(log?.payloadAntes as object).sort()).toEqual([
        'fimEvento',
        'inicioEvento',
      ]);
    });

    it('mudar só o título não avisa ninguém, mas vai para o log', async () => {
      const aluno = await novoAluno();
      const id = await publicar();

      await como(tokenAutor, 'patch', `${COMUNICADOS}/${id}`)
        .send({ titulo: 'E2E Regra renomeada' })
        .expect(200);

      expect(await notificacoesDe(aluno.id, 'EVENTO_ALTERADO')).toHaveLength(0);
      expect(
        await amb.prisma.logAuditoria.count({
          where: { acao: 'COMUNICADO_EDITADO', entidadeId: id },
        }),
      ).toBe(1);
    });

    it('editar rascunho não vai para o log', async () => {
      const { body } = await como(tokenAutor, 'post', COMUNICADOS)
        .send({
          titulo: 'E2E Rascunho',
          corpo: 'x',
          nivel: NivelObrig.INFORMATIVO,
          ...EM_EXIBICAO,
          segmentos: [{ cursoId, serie: null, turno: null }],
        })
        .expect(201);
      const id = (body as { id: string }).id;

      await como(tokenAutor, 'patch', `${COMUNICADOS}/${id}`)
        .send({ titulo: 'E2E Rascunho 2' })
        .expect(200);

      expect(
        await amb.prisma.logAuditoria.count({
          where: { acao: 'COMUNICADO_EDITADO', entidadeId: id },
        }),
      ).toBe(0);
    });
  });

  describe('arquivar cancela o evento futuro (§5.8.3)', () => {
    it('avisa, tira dos próximos, cancela no .ics e o aluno ainda abre só para ler', async () => {
      const vai = await novoAluno();
      const dispensou = await novoAluno();
      const id = await publicar();
      await como(dispensou.token, 'post', `${COMUNICADOS}/${id}/dispensa`)
        .send({ justificativa: JUSTIFICATIVA })
        .expect(200);

      await como(tokenAutor, 'post', `${COMUNICADOS}/${id}/arquivar`).expect(200);

      expect(await notificacoesDe(vai.id, 'EVENTO_CANCELADO')).toEqual([
        expect.objectContaining({ entidadeId: id, linkRelativo: '/agenda' }),
      ]);
      expect(await notificacoesDe(dispensou.id, 'EVENTO_CANCELADO')).toHaveLength(0);

      const { body: agenda } = await como(vai.token, 'get', `${API}/agenda`).expect(200);
      expect(agenda).toEqual([
        expect.objectContaining({
          comunicado: expect.objectContaining({
            id,
            status: 'ARQUIVADO',
            eventoCancelado: true,
          }),
        }),
      ]);

      const { body: proximos } = await como(vai.token, 'get', `${API}/agenda/proximos`).expect(
        200,
      );
      expect(proximos).toEqual([]);

      const ics = await como(vai.token, 'get', `${API}/agenda/exportar.ics`).expect(200);
      expect(ics.text).toContain('STATUS:CANCELLED');

      await como(vai.token, 'get', `${COMUNICADOS}/${id}`).expect(200);
      await como(vai.token, 'post', `${COMUNICADOS}/${id}/leitura`).expect(200);
      const { body: erro } = await como(vai.token, 'post', `${COMUNICADOS}/${id}/dispensa`)
        .send({ justificativa: JUSTIFICATIVA })
        .expect(403);
      expect(erro).toMatchObject({ codigo: 'SEM_PERMISSAO' });
    });

    it('despublicar um evento futuro também avisa o cancelamento', async () => {
      const aluno = await novoAluno();
      const id = await publicar();

      await como(tokenAutor, 'post', `${COMUNICADOS}/${id}/despublicar`).expect(200);

      expect(await notificacoesDe(aluno.id, 'EVENTO_CANCELADO')).toHaveLength(1);
    });

    it('aluno de fora do público continua sem abrir o arquivado', async () => {
      const fora = await novoAluno(Serie.PRIMEIRO, Turno.MANHA);
      const id = await publicar();
      await como(tokenAutor, 'post', `${COMUNICADOS}/${id}/arquivar`).expect(200);

      await como(fora.token, 'get', `${COMUNICADOS}/${id}`).expect(403);
    });

    it('ler o comunicado marca como lidas as notificações dele', async () => {
      const aluno = await novoAluno();
      const id = await publicar();
      expect(await notificacoesDe(aluno.id, 'COMUNICADO_OBRIGATORIO')).toEqual([
        expect.objectContaining({ lidaEm: null }),
      ]);

      await como(aluno.token, 'post', `${COMUNICADOS}/${id}/leitura`).expect(200);

      expect(await notificacoesDe(aluno.id, 'COMUNICADO_OBRIGATORIO')).toEqual([
        expect.objectContaining({ lidaEm: expect.any(Date) }),
      ]);
    });
  });

  describe('o Super Admin não tranca o sistema', () => {
    it('não desativa a própria conta', async () => {
      const { body } = await como(tokenSa, 'patch', `${API}/usuarios/${saId}/status`)
        .send({ ativo: false })
        .expect(422);
      expect(body).toMatchObject({ codigo: 'OPERACAO_NA_PROPRIA_CONTA' });
    });

    it('não exclui a própria conta', async () => {
      const { body } = await como(tokenSa, 'delete', `${API}/usuarios/${saId}`).expect(422);
      expect(body).toMatchObject({ codigo: 'OPERACAO_NA_PROPRIA_CONTA' });
    });
  });

  describe('PATCH /usuarios/:id/credenciais', () => {
    it('troca a matrícula do aluno: a nova entra, a antiga não', async () => {
      const aluno = await novoAluno();
      const antiga = `9999${numero}`;

      await como(tokenSa, 'patch', `${API}/usuarios/${aluno.id}/credenciais`)
        .send({ matricula: '99996200' })
        .expect(200);

      await request(amb.servidor)
        .post(`${API}/auth/login`)
        .send({ identificador: '99996200', senha: SENHA_DE_TESTE })
        .expect(200);
      await request(amb.servidor)
        .post(`${API}/auth/login`)
        .send({ identificador: antiga, senha: SENHA_DE_TESTE })
        .expect(401);
    });

    it('remove o e-mail do aluno', async () => {
      const aluno = await novoAluno();

      const { body } = await como(tokenSa, 'patch', `${API}/usuarios/${aluno.id}/credenciais`)
        .send({ email: null })
        .expect(200);

      expect((body as { usuario: { email: string | null } }).usuario.email).toBeNull();
    });

    it('gestão não fica sem e-mail nem ganha matrícula: CREDENCIAL_INCOMPATIVEL', async () => {
      const gestor = await criarUsuario(amb.prisma, 'e2e.reg.gestor@pidge.test', Papel.ADMIN);

      for (const corpo of [{ email: null }, { matricula: '99996300' }]) {
        const { body } = await como(tokenSa, 'patch', `${API}/usuarios/${gestor}/credenciais`)
          .send(corpo)
          .expect(422);
        expect(body).toMatchObject({ codigo: 'CREDENCIAL_INCOMPATIVEL' });
      }
    });

    it('matrícula de outra pessoa é MATRICULA_EM_USO', async () => {
      const um = await novoAluno();
      const outro = await novoAluno();

      const { body } = await como(tokenSa, 'patch', `${API}/usuarios/${um.id}/credenciais`)
        .send({ matricula: `9999${numero}` })
        .expect(409);
      expect(body).toMatchObject({ codigo: 'MATRICULA_EM_USO' });
      expect(outro.id).not.toBe(um.id);
    });

    it('sem e-mail nem matrícula é 400', async () => {
      const aluno = await novoAluno();
      await como(tokenSa, 'patch', `${API}/usuarios/${aluno.id}/credenciais`)
        .send({})
        .expect(400);
    });
  });

  describe('curso desativado para de ser oferecido', () => {
    let inativoId: string;
    let alunoDoInativo: Aluno;

    beforeAll(async () => {
      const curso = await amb.prisma.curso.create({
        data: { nome: 'E2E Curso Encerrado', sigla: 'ZZX' },
      });
      inativoId = curso.id;
      alunoDoInativo = await novoAluno(Serie.TERCEIRO, Turno.NOITE, inativoId);
      await como(tokenSa, 'patch', `${API}/cursos/${inativoId}`)
        .send({ ativo: false })
        .expect(200);
    });

    it('some de GET /cursos, mas volta com incluirInativos', async () => {
      const { body: ativos } = await como(tokenAutor, 'get', `${API}/cursos`).expect(200);
      expect((ativos as { id: string }[]).some((c) => c.id === inativoId)).toBe(false);

      const { body: todos } = await como(
        tokenAutor,
        'get',
        `${API}/cursos?incluirInativos=true`,
      ).expect(200);
      expect(todos).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: inativoId, ativo: false })]),
      );
    });

    it('recusa matrícula nova: CURSO_INATIVO', async () => {
      const { body } = await como(tokenSa, 'post', `${API}/usuarios`)
        .send({
          nome: 'E2E Aluno Recusado',
          papel: Papel.ALUNO,
          matricula: '99996400',
          cursoId: inativoId,
          serie: Serie.PRIMEIRO,
          turno: Turno.MANHA,
          anoLetivo: ANO,
        })
        .expect(422);
      expect(body).toMatchObject({ codigo: 'CURSO_INATIVO' });
    });

    it('recusa transferência para ele, mas deixa quem já está mudar de turno', async () => {
      const outro = await novoAluno();
      const { body } = await como(tokenSa, 'patch', `${API}/usuarios/${outro.id}`)
        .send({ cursoId: inativoId })
        .expect(422);
      expect(body).toMatchObject({ codigo: 'CURSO_INATIVO' });

      await como(tokenSa, 'patch', `${API}/usuarios/${alunoDoInativo.id}`)
        .send({ cursoId: inativoId, turno: Turno.TARDE })
        .expect(200);
    });

    it('quem já está nele continua recebendo comunicados', async () => {
      const id = await publicar({
        segmentos: [{ cursoId: inativoId, serie: null, turno: null }],
        nivel: NivelObrig.INFORMATIVO,
      });

      await como(alunoDoInativo.token, 'get', `${COMUNICADOS}/${id}`).expect(200);
    });
  });

  describe('rotina de manutenção', () => {
    const manutencao = () => amb.app.get(ManutencaoService);

    it('arquiva o publicado vencido, em silêncio, com log de ator nulo', async () => {
      const id = await publicar();
      await amb.prisma.comunicado.update({
        where: { id },
        data: {
          inicioExibicao: new Date(Date.now() - 10 * DIA),
          fimExibicao: new Date(Date.now() - HORA),
          inicioEvento: new Date(Date.now() - 3 * HORA),
          fimEvento: new Date(Date.now() - 2 * HORA),
        },
      });

      const resultado = await manutencao().executar();

      expect(resultado.comunicadosArquivados).toBeGreaterThanOrEqual(1);
      expect(
        (await amb.prisma.comunicado.findUnique({ where: { id } }))?.status,
      ).toBe(StatusComunicado.ARQUIVADO);
      expect(
        await amb.prisma.logAuditoria.findFirst({
          where: { acao: 'COMUNICADO_ARQUIVADO', entidadeId: id },
        }),
      ).toMatchObject({ atorId: null, payloadDepois: { motivo: 'FIM_DA_EXIBICAO' } });
    });

    it('apaga anexo órfão com mais de 24h e deixa o recente', async () => {
      const autor = await amb.prisma.usuario.findFirstOrThrow({
        where: { email: EMAIL_AUTOR },
      });
      const dados = {
        url: '/x',
        nomeArquivo: 'x.pdf',
        mimeType: 'application/pdf',
        tamanhoBytes: 1,
        enviadoPorId: autor.id,
      };
      const velho = await amb.prisma.anexo.create({
        data: { ...dados, criadoEm: new Date(Date.now() - 2 * DIA) },
      });
      const novo = await amb.prisma.anexo.create({ data: dados });

      await manutencao().executar();

      expect(await amb.prisma.anexo.findUnique({ where: { id: velho.id } })).toBeNull();
      expect(await amb.prisma.anexo.findUnique({ where: { id: novo.id } })).not.toBeNull();
    });

    it('expurga notificação lida há mais de 180 dias e sessão expirada', async () => {
      const aluno = await novoAluno();
      const velha = await amb.prisma.notificacao.create({
        data: {
          usuarioId: aluno.id,
          tipo: 'COMUNICADO_OBRIGATORIO',
          titulo: 't',
          mensagem: 'm',
          lidaEm: new Date(Date.now() - 200 * DIA),
        },
      });
      const sessao = await amb.prisma.sessao.create({
        data: {
          usuarioId: aluno.id,
          tokenHash: `e2e-${aluno.id}`,
          expiraEm: new Date(Date.now() - HORA),
        },
      });

      await manutencao().executar();

      expect(await amb.prisma.notificacao.findUnique({ where: { id: velha.id } })).toBeNull();
      expect(await amb.prisma.sessao.findUnique({ where: { id: sessao.id } })).toBeNull();
    });
  });
});
