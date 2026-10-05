import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { NivelObrig, Papel, Serie, Turno } from '@prisma/client';
import request from 'supertest';

import {
  Ambiente,
  autenticar,
  criarUsuario,
  limparDadosDeTeste,
  subirAplicacao,
} from './ambiente';

// Antes de subir a aplicação: os testes gravam em pasta temporária, nunca na
// pasta de uploads de quem está desenvolvendo.
const PASTA = mkdtempSync(join(tmpdir(), 'pidge-e2e-uploads-'));
process.env.UPLOADS_DIR = PASTA;

const UPLOADS = '/api/v1/uploads';
const COMUNICADOS = '/api/v1/comunicados';
const ANO = 2026;
const HORA = 3_600_000;

const EMAIL_SA = 'e2e.upl.sa@pidge.test';
const EMAIL_ADMIN = 'e2e.upl.admin@pidge.test';
const EMAIL_GREMIO = 'e2e.upl.gremio@pidge.test';
const EMAIL_ALUNO = 'e2e.upl.aluno@pidge.test';
const EMAIL_ALUNO_FORA = 'e2e.upl.aluno.fora@pidge.test';

const ID_INEXISTENTE = '00000000-0000-4000-8000-000000000000';

const PDF = Buffer.from('%PDF-1.7\n%conteudo de teste\n', 'latin1');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP = Buffer.concat([
  Buffer.from('RIFF', 'latin1'),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from('WEBPVP8 ', 'latin1'),
]);

interface UploadDaResposta {
  id: string;
  url: string;
  mimeType: string;
}

describe('Uploads (e2e)', () => {
  let amb: Ambiente;
  let tokenSa: string;
  let tokenAdmin: string;
  let tokenGremio: string;
  let tokenAluno: string;
  let tokenAlunoFora: string;
  let cursoId: string;

  beforeAll(async () => {
    amb = await subirAplicacao();
    await limparDadosDeTeste(amb.prisma);

    const curso = await amb.prisma.curso.create({
      data: { nome: 'E2E Curso Uploads', sigla: 'ZZU' },
    });
    cursoId = curso.id;

    await criarUsuario(amb.prisma, EMAIL_SA, Papel.SUPER_ADMIN);
    await criarUsuario(amb.prisma, EMAIL_ADMIN, Papel.ADMIN);
    await criarUsuario(amb.prisma, EMAIL_GREMIO, Papel.GREMIO);
    await matricular(EMAIL_ALUNO, 'ZZU9001', Serie.TERCEIRO, Turno.TARDE);
    await matricular(EMAIL_ALUNO_FORA, 'ZZU9002', Serie.PRIMEIRO, Turno.MANHA);

    tokenSa = await autenticar(amb.servidor, EMAIL_SA);
    tokenAdmin = await autenticar(amb.servidor, EMAIL_ADMIN);
    tokenGremio = await autenticar(amb.servidor, EMAIL_GREMIO);
    tokenAluno = await autenticar(amb.servidor, EMAIL_ALUNO);
    tokenAlunoFora = await autenticar(amb.servidor, EMAIL_ALUNO_FORA);
  });

  afterAll(async () => {
    await limparDadosDeTeste(amb.prisma);
    await amb.app.close();
    rmSync(PASTA, { recursive: true, force: true });
  });

  afterEach(async () => {
    await amb.prisma.comunicado.deleteMany({
      where: { titulo: { startsWith: 'E2E ' } },
    });
  });

  async function matricular(
    email: string,
    matricula: string,
    serie: Serie,
    turno: Turno,
  ): Promise<void> {
    const id = await criarUsuario(amb.prisma, email, Papel.ALUNO, matricula);
    await amb.prisma.perfilAluno.create({
      data: { usuarioId: id, anoLetivo: ANO, cursoId, serie, turno },
    });
  }

  const enviar = (
    token: string,
    conteudo: Buffer = PDF,
    nome = 'edital.pdf',
    contentType = 'application/pdf',
  ) =>
    request(amb.servidor)
      .post(UPLOADS)
      .set('Authorization', `Bearer ${token}`)
      .attach('arquivo', conteudo, { filename: nome, contentType });

  async function enviarComo(token: string): Promise<UploadDaResposta> {
    const { body } = await enviar(token).expect(201);
    return body as UploadDaResposta;
  }

  /** Baixa o conteúdo como Buffer, qualquer que seja o Content-Type. */
  const baixar = (id: string, token: string) =>
    request(amb.servidor)
      .get(`${UPLOADS}/${id}/arquivo`)
      .set('Authorization', `Bearer ${token}`)
      .buffer(true)
      .parse((res, fim) => {
        const pedacos: Buffer[] = [];
        res.on('data', (pedaco: Buffer) => pedacos.push(pedaco));
        res.on('end', () => fim(null, Buffer.concat(pedacos)));
      });

  /** Comunicado para o 3º ano tarde, com os anexos informados. */
  async function criarComunicado(
    anexosIds: string[],
    publicar: boolean,
  ): Promise<string> {
    const criado = await request(amb.servidor)
      .post(COMUNICADOS)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        titulo: 'E2E Uploads',
        corpo: '## Conteúdo',
        nivel: NivelObrig.INFORMATIVO,
        inicioExibicao: new Date(Date.now() - 24 * HORA).toISOString(),
        fimExibicao: new Date(Date.now() + 24 * HORA).toISOString(),
        segmentos: [{ cursoId, serie: Serie.TERCEIRO, turno: Turno.TARDE }],
        anexosIds,
      })
      .expect(201);

    const id = (criado.body as { id: string }).id;

    if (publicar) {
      await request(amb.servidor)
        .post(`${COMUNICADOS}/${id}/publicar`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({})
        .expect(200);
    }

    return id;
  }

  describe('POST /uploads', () => {
    it('devolve { id, url, mimeType } e grava o arquivo com o id como nome', async () => {
      const { body } = await enviar(tokenAdmin).expect(201);
      const upload = body as UploadDaResposta;

      expect(upload).toEqual({
        id: upload.id,
        url: `${UPLOADS}/${upload.id}/arquivo`,
        mimeType: 'application/pdf',
      });
      expect(readdirSync(PASTA)).toContain(upload.id);

      const anexo = await amb.prisma.anexo.findUnique({
        where: { id: upload.id },
        include: { enviadoPor: { select: { email: true } } },
      });
      expect(anexo).toMatchObject({
        comunicadoId: null,
        nomeArquivo: 'edital.pdf',
        mimeType: 'application/pdf',
        tamanhoBytes: PDF.length,
        enviadoPor: { email: EMAIL_ADMIN },
      });
    });

    it.each([
      ['image/png', PNG, 'foto.png'],
      ['image/jpeg', JPEG, 'foto.jpg'],
      ['image/webp', WEBP, 'foto.webp'],
      ['application/pdf', PDF, 'edital.pdf'],
    ])('aceita %s', async (tipo, conteudo, nome) => {
      const { body } = await enviar(tokenAdmin, conteudo, nome, tipo).expect(201);

      expect((body as UploadDaResposta).mimeType).toBe(tipo);
    });

    it('grêmio e Super Admin também enviam', async () => {
      await enviar(tokenGremio).expect(201);
      await enviar(tokenSa).expect(201);
    });

    it('aluno não envia', async () => {
      const { body } = await enviar(tokenAluno).expect(403);

      expect(body).toMatchObject({ codigo: 'SEM_PERMISSAO' });
    });

    it('sem token é 401', async () => {
      await request(amb.servidor)
        .post(UPLOADS)
        .attach('arquivo', PDF, 'edital.pdf')
        .expect(401);
    });

    it('sem arquivo é ANEXO_INVALIDO', async () => {
      const { body } = await request(amb.servidor)
        .post(UPLOADS)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(422);

      expect(body).toMatchObject({ codigo: 'ANEXO_INVALIDO' });
    });

    it.each([
      ['tipo fora da lista', Buffer.from('GIF89a......'), 'a.gif', 'image/gif'],
      ['texto com nome e tipo de PDF', Buffer.from('nao sou pdf'), 'a.pdf', 'application/pdf'],
      ['PNG enviado como PDF', PNG, 'a.pdf', 'application/pdf'],
      ['arquivo vazio', Buffer.alloc(0), 'a.pdf', 'application/pdf'],
    ])('recusa %s com ANEXO_INVALIDO e não grava nada', async (_caso, conteudo, nome, tipo) => {
      const antes = readdirSync(PASTA).length;

      const { body } = await enviar(tokenAdmin, conteudo, nome, tipo).expect(422);

      expect(body).toMatchObject({ codigo: 'ANEXO_INVALIDO' });
      expect(readdirSync(PASTA)).toHaveLength(antes);
    });

    it('acima de 5 MB é 413 e não grava nada', async () => {
      const antes = readdirSync(PASTA).length;
      const grande = Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]);

      await enviar(tokenAdmin, grande).expect(413);

      expect(readdirSync(PASTA)).toHaveLength(antes);
    });

    it('nome com caminho vira só o nome do arquivo', async () => {
      const { body } = await enviar(tokenAdmin, PDF, '../../segredo/edital.pdf').expect(201);

      const anexo = await amb.prisma.anexo.findUnique({
        where: { id: (body as UploadDaResposta).id },
      });
      expect(anexo?.nomeArquivo).toBe('edital.pdf');
    });
  });

  describe('vínculo com o comunicado', () => {
    it('o upload entra pelo anexosIds e aparece no comunicado com a url', async () => {
      const upload = await enviarComo(tokenAdmin);

      const id = await criarComunicado([upload.id], false);

      const { body } = await request(amb.servidor)
        .get(`${COMUNICADOS}/${id}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(200);

      expect((body as { anexos: unknown[] }).anexos).toEqual([
        expect.objectContaining({
          id: upload.id,
          url: upload.url,
          nomeArquivo: 'edital.pdf',
          mimeType: 'application/pdf',
          tamanhoBytes: PDF.length,
        }),
      ]);
    });

    it('mais de 10 anexos é ANEXO_INVALIDO', async () => {
      const ids = Array.from(
        { length: 11 },
        (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      );

      const { body } = await request(amb.servidor)
        .post(COMUNICADOS)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({
          titulo: 'E2E Uploads demais',
          corpo: '## Conteúdo',
          nivel: NivelObrig.INFORMATIVO,
          inicioExibicao: new Date(Date.now() - HORA).toISOString(),
          fimExibicao: new Date(Date.now() + HORA).toISOString(),
          segmentos: [{ cursoId, serie: Serie.TERCEIRO, turno: Turno.TARDE }],
          anexosIds: ids,
        })
        .expect(422);

      expect(body).toMatchObject({
        codigo: 'ANEXO_INVALIDO',
        detalhes: { maximo: 10, enviados: 11 },
      });
    });
  });

  describe('GET /uploads/:id/arquivo', () => {
    it('devolve os mesmos bytes, com o tipo e o nome gravados', async () => {
      const { body } = await enviar(tokenAdmin, PDF, 'relatório final.pdf').expect(201);

      const resposta = await baixar((body as UploadDaResposta).id, tokenAdmin).expect(200);

      expect((resposta.body as Buffer).equals(PDF)).toBe(true);
      expect(resposta.headers['content-type']).toBe('application/pdf');
      expect(resposta.headers['content-length']).toBe(String(PDF.length));
      expect(resposta.headers['content-disposition']).toBe(
        `inline; filename*=UTF-8''${encodeURIComponent('relatório final.pdf')}`,
      );
      expect(resposta.headers['x-content-type-options']).toBe('nosniff');
    });

    it('sem token é 401: o link sozinho não abre o arquivo', async () => {
      const upload = await enviarComo(tokenAdmin);

      await request(amb.servidor).get(`${UPLOADS}/${upload.id}/arquivo`).expect(401);
    });

    it('gestão baixa órfão de outro gestor', async () => {
      const upload = await enviarComo(tokenAdmin);

      await baixar(upload.id, tokenGremio).expect(200);
    });

    it('aluno do público baixa anexo de comunicado publicado', async () => {
      const upload = await enviarComo(tokenAdmin);
      await criarComunicado([upload.id], true);

      const resposta = await baixar(upload.id, tokenAluno).expect(200);

      expect((resposta.body as Buffer).equals(PDF)).toBe(true);
    });

    it('aluno de fora do público não baixa', async () => {
      const upload = await enviarComo(tokenAdmin);
      await criarComunicado([upload.id], true);

      await baixar(upload.id, tokenAlunoFora).expect(403);
    });

    it('aluno não baixa anexo de rascunho nem anexo órfão', async () => {
      const deRascunho = await enviarComo(tokenAdmin);
      await criarComunicado([deRascunho.id], false);
      const orfao = await enviarComo(tokenAdmin);

      await baixar(deRascunho.id, tokenAluno).expect(403);
      await baixar(orfao.id, tokenAluno).expect(403);
    });

    it('anexo inexistente é ANEXO_INVALIDO', async () => {
      const { body } = await request(amb.servidor)
        .get(`${UPLOADS}/${ID_INEXISTENTE}/arquivo`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(422);

      expect(body).toMatchObject({ codigo: 'ANEXO_INVALIDO' });
    });

    it('id que não é uuid é 400', async () => {
      await request(amb.servidor)
        .get(`${UPLOADS}/..%2F..%2F.env/arquivo`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(400);
    });
  });

  describe('DELETE /uploads/:id', () => {
    it('quem enviou remove o órfão: some a linha e some o arquivo', async () => {
      const upload = await enviarComo(tokenAdmin);

      await request(amb.servidor)
        .delete(`${UPLOADS}/${upload.id}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(204);

      expect(
        await amb.prisma.anexo.findUnique({ where: { id: upload.id } }),
      ).toBeNull();
      expect(readdirSync(PASTA)).not.toContain(upload.id);
    });

    it('outro gestor recebe NAO_E_AUTOR e o anexo fica', async () => {
      const upload = await enviarComo(tokenAdmin);

      const { body } = await request(amb.servidor)
        .delete(`${UPLOADS}/${upload.id}`)
        .set('Authorization', `Bearer ${tokenGremio}`)
        .expect(403);

      expect(body).toMatchObject({ codigo: 'NAO_E_AUTOR' });
      expect(readdirSync(PASTA)).toContain(upload.id);
    });

    it('Super Admin remove órfão de terceiro', async () => {
      const upload = await enviarComo(tokenGremio);

      await request(amb.servidor)
        .delete(`${UPLOADS}/${upload.id}`)
        .set('Authorization', `Bearer ${tokenSa}`)
        .expect(204);
    });

    it('anexo já vinculado a comunicado não é removido por aqui', async () => {
      const upload = await enviarComo(tokenAdmin);
      await criarComunicado([upload.id], false);

      const { body } = await request(amb.servidor)
        .delete(`${UPLOADS}/${upload.id}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(422);

      expect(body).toMatchObject({ codigo: 'ANEXO_INVALIDO' });
      expect(readdirSync(PASTA)).toContain(upload.id);
    });

    it('anexo inexistente é ANEXO_INVALIDO', async () => {
      const { body } = await request(amb.servidor)
        .delete(`${UPLOADS}/${ID_INEXISTENTE}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(422);

      expect(body).toMatchObject({ codigo: 'ANEXO_INVALIDO' });
    });

    it('aluno não remove', async () => {
      const upload = await enviarComo(tokenAdmin);

      await request(amb.servidor)
        .delete(`${UPLOADS}/${upload.id}`)
        .set('Authorization', `Bearer ${tokenAluno}`)
        .expect(403);
    });
  });
});
