import { Papel, StatusComunicado } from '@prisma/client';

import type { ArmazenamentoDeArquivos } from './armazenamento-de-arquivos';
import type { ArquivoRecebido } from './tipos';
import { UploadsService } from './uploads.service';
import type { UsuarioAutenticado } from '../auth/tipos';
import { ComunicadoPolicyService } from '../comunicados/comunicado-policy.service';
import {
  AnexoInvalido,
  NaoEAutor,
  SemPermissao,
} from '../comum/erros/erros-de-dominio';
import { PrismaService } from '../comum/prisma/prisma.service';

const ID = '11111111-1111-4111-8111-111111111111';
const UUID = /^[0-9a-f-]{36}$/;

const PDF = Buffer.from('%PDF-1.7\nconteudo', 'latin1');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

function usuario(papel: Papel, id = 'uuid-admin'): UsuarioAutenticado {
  return {
    id,
    nome: 'Fulano',
    email: 'fulano@pidge.test',
    matricula: null,
    papel,
    precisaTrocarSenha: false,
  };
}

const ADMIN = usuario(Papel.ADMIN);

function arquivo(extra: Partial<ArquivoRecebido> = {}): ArquivoRecebido {
  return {
    originalname: 'edital.pdf',
    mimetype: 'application/pdf',
    buffer: PDF,
    ...extra,
  };
}

function montar() {
  const ordem: string[] = [];

  const prisma = {
    anexo: {
      create: jest.fn().mockImplementation(() => {
        ordem.push('banco:create');
        return Promise.resolve({});
      }),
      delete: jest.fn().mockImplementation(() => {
        ordem.push('banco:delete');
        return Promise.resolve({});
      }),
      findUnique: jest.fn().mockResolvedValue(null),
    },
  };

  const armazenamento = {
    salvar: jest.fn().mockImplementation(() => {
      ordem.push('disco:salvar');
      return Promise.resolve();
    }),
    remover: jest.fn().mockImplementation(() => {
      ordem.push('disco:remover');
      return Promise.resolve();
    }),
    ler: jest.fn().mockResolvedValue(PDF),
    listar: jest.fn().mockResolvedValue([]),
  };

  const politica = { garantirPodeVer: jest.fn().mockResolvedValue(undefined) };

  const servico = new UploadsService(
    prisma as unknown as PrismaService,
    politica as unknown as ComunicadoPolicyService,
    armazenamento as ArmazenamentoDeArquivos,
  );

  return { servico, prisma, armazenamento, politica, ordem };
}

describe('UploadsService.enviar', () => {
  it('grava o arquivo antes da linha no banco e devolve { id, url, mimeType }', async () => {
    const { servico, prisma, armazenamento, ordem } = montar();

    const criado = await servico.enviar(arquivo(), ADMIN);

    expect(ordem).toEqual(['disco:salvar', 'banco:create']);
    expect(criado.id).toMatch(UUID);
    expect(criado).toEqual({
      id: criado.id,
      url: `/api/v1/uploads/${criado.id}/arquivo`,
      mimeType: 'application/pdf',
    });
    expect(armazenamento.salvar).toHaveBeenCalledWith(criado.id, PDF);
    expect(prisma.anexo.create).toHaveBeenCalledWith({
      data: {
        id: criado.id,
        url: criado.url,
        nomeArquivo: 'edital.pdf',
        mimeType: 'application/pdf',
        tamanhoBytes: PDF.length,
        enviadoPorId: ADMIN.id,
      },
    });
  });

  it('se o banco falhar, o arquivo recém-gravado é removido', async () => {
    const { servico, prisma, armazenamento } = montar();
    prisma.anexo.create.mockRejectedValue(new Error('banco fora do ar'));

    await expect(servico.enviar(arquivo(), ADMIN)).rejects.toThrow(
      'banco fora do ar',
    );

    const chave = armazenamento.salvar.mock.calls[0][0] as string;
    expect(armazenamento.remover).toHaveBeenCalledWith(chave);
  });

  it('se o disco falhar, nada vai para o banco', async () => {
    const { servico, prisma, armazenamento } = montar();
    armazenamento.salvar.mockRejectedValue(new Error('disco cheio'));

    await expect(servico.enviar(arquivo(), ADMIN)).rejects.toThrow('disco cheio');
    expect(prisma.anexo.create).not.toHaveBeenCalled();
  });

  it.each([
    ['sem arquivo', undefined],
    ['arquivo vazio', arquivo({ buffer: Buffer.alloc(0) })],
    ['conteúdo de tipo não aceito', arquivo({ buffer: Buffer.from('MZ executavel') })],
    ['PNG dizendo que é PDF', arquivo({ buffer: PNG })],
    ['PDF dizendo que é PNG', arquivo({ mimetype: 'image/png' })],
    ['maior que 5 MB', arquivo({ buffer: Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]) })],
  ])('recusa %s com ANEXO_INVALIDO, sem gravar nada', async (_caso, recebido) => {
    const { servico, prisma, armazenamento } = montar();

    await expect(servico.enviar(recebido, ADMIN)).rejects.toThrow(AnexoInvalido);
    expect(armazenamento.salvar).not.toHaveBeenCalled();
    expect(prisma.anexo.create).not.toHaveBeenCalled();
  });

  it.each([
    ['caminho do Windows', 'C:\\Users\\ana\\Documentos\\edital.pdf', 'edital.pdf'],
    ['caminho com ../', '../../etc/edital.pdf', 'edital.pdf'],
    ['UTF-8 lido como latin1 pelo multer', 'relatÃ³rio.pdf', 'relatório.pdf'],
    ['latin1 de verdade', 'relat\u00f3rio.pdf', 'relat\u00f3rio.pdf'],
    ['caracteres de controle', 'edi\u0000tal\n.pdf', 'edital.pdf'],
    ['nome vazio', '   ', 'arquivo'],
  ])('limpa o nome original: %s', async (_caso, original, esperado) => {
    const { servico, prisma } = montar();

    await servico.enviar(arquivo({ originalname: original }), ADMIN);

    expect(prisma.anexo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ nomeArquivo: esperado }) as unknown,
      }),
    );
  });
});

describe('UploadsService.remover', () => {
  it('quem enviou remove o órfão: linha primeiro, arquivo depois', async () => {
    const { servico, prisma, ordem } = montar();
    prisma.anexo.findUnique.mockResolvedValue({
      comunicadoId: null,
      enviadoPorId: ADMIN.id,
    });

    await servico.remover(ID, ADMIN);

    expect(ordem).toEqual(['banco:delete', 'disco:remover']);
  });

  it('Super Admin remove órfão de qualquer um, até sem dono registrado', async () => {
    const { servico, prisma } = montar();
    prisma.anexo.findUnique.mockResolvedValue({
      comunicadoId: null,
      enviadoPorId: null,
    });

    await expect(
      servico.remover(ID, usuario(Papel.SUPER_ADMIN, 'uuid-sa')),
    ).resolves.toBeUndefined();
    expect(prisma.anexo.delete).toHaveBeenCalledWith({ where: { id: ID } });
  });

  it('outro gestor recebe NAO_E_AUTOR', async () => {
    const { servico, prisma } = montar();
    prisma.anexo.findUnique.mockResolvedValue({
      comunicadoId: null,
      enviadoPorId: 'uuid-outro',
    });

    await expect(servico.remover(ID, ADMIN)).rejects.toThrow(NaoEAutor);
    expect(prisma.anexo.delete).not.toHaveBeenCalled();
  });

  it('anexo já vinculado não sai por aqui', async () => {
    const { servico, prisma, armazenamento } = montar();
    prisma.anexo.findUnique.mockResolvedValue({
      comunicadoId: 'uuid-comunicado',
      enviadoPorId: ADMIN.id,
    });

    await expect(servico.remover(ID, ADMIN)).rejects.toThrow(AnexoInvalido);
    expect(prisma.anexo.delete).not.toHaveBeenCalled();
    expect(armazenamento.remover).not.toHaveBeenCalled();
  });

  it('anexo inexistente é ANEXO_INVALIDO', async () => {
    const { servico } = montar();

    await expect(servico.remover(ID, ADMIN)).rejects.toThrow(AnexoInvalido);
  });

  it('falha ao apagar o arquivo não desfaz a remoção', async () => {
    const { servico, prisma, armazenamento } = montar();
    prisma.anexo.findUnique.mockResolvedValue({
      comunicadoId: null,
      enviadoPorId: ADMIN.id,
    });
    armazenamento.remover.mockRejectedValue(new Error('arquivo em uso'));

    await expect(servico.remover(ID, ADMIN)).resolves.toBeUndefined();
    expect(prisma.anexo.delete).toHaveBeenCalled();
  });
});

describe('UploadsService.baixar', () => {
  const comunicado = {
    autorId: 'uuid-autor',
    status: StatusComunicado.PUBLICADO,
    inicioExibicao: new Date('2026-09-01T00:00:00.000Z'),
    fimExibicao: new Date('2026-12-01T00:00:00.000Z'),
    deletadoEm: null,
    segmentos: [{ cursoId: null, serie: null, turno: null }],
  };

  const anexoDe = (doComunicado: typeof comunicado | null) => ({
    mimeType: 'application/pdf',
    nomeArquivo: 'edital.pdf',
    comunicado: doComunicado,
  });

  const ALUNO = usuario(Papel.ALUNO, 'uuid-aluno');

  it('gestão baixa qualquer anexo, inclusive órfão, sem passar pela política', async () => {
    const { servico, prisma, politica } = montar();
    prisma.anexo.findUnique.mockResolvedValue(anexoDe(null));

    const baixado = await servico.baixar(ID, ADMIN);

    expect(baixado).toEqual({
      conteudo: PDF,
      mimeType: 'application/pdf',
      nomeArquivo: 'edital.pdf',
    });
    expect(politica.garantirPodeVer).not.toHaveBeenCalled();
  });

  it('aluno baixa anexo de comunicado que pode abrir', async () => {
    const { servico, prisma, politica } = montar();
    prisma.anexo.findUnique.mockResolvedValue(anexoDe(comunicado));

    await expect(servico.baixar(ID, ALUNO)).resolves.toBeDefined();
    expect(politica.garantirPodeVer).toHaveBeenCalledWith(comunicado, ALUNO);
  });

  it('aluno não baixa anexo de comunicado que não pode abrir', async () => {
    const { servico, prisma, politica, armazenamento } = montar();
    prisma.anexo.findUnique.mockResolvedValue(anexoDe(comunicado));
    politica.garantirPodeVer.mockRejectedValue(new SemPermissao());

    await expect(servico.baixar(ID, ALUNO)).rejects.toThrow(SemPermissao);
    expect(armazenamento.ler).not.toHaveBeenCalled();
  });

  it.each([
    ['órfão', null],
    ['de comunicado excluído', { ...comunicado, deletadoEm: new Date() }],
  ])('aluno não baixa anexo %s', async (_caso, doComunicado) => {
    const { servico, prisma, armazenamento } = montar();
    prisma.anexo.findUnique.mockResolvedValue(anexoDe(doComunicado));

    await expect(servico.baixar(ID, ALUNO)).rejects.toThrow(SemPermissao);
    expect(armazenamento.ler).not.toHaveBeenCalled();
  });

  it('anexo inexistente é ANEXO_INVALIDO', async () => {
    const { servico } = montar();

    await expect(servico.baixar(ID, ADMIN)).rejects.toThrow(AnexoInvalido);
  });

  it('linha sem arquivo propaga o erro do armazenamento', async () => {
    const { servico, prisma, armazenamento } = montar();
    prisma.anexo.findUnique.mockResolvedValue(anexoDe(null));
    armazenamento.ler.mockRejectedValue(new Error('ENOENT'));

    await expect(servico.baixar(ID, ADMIN)).rejects.toThrow('ENOENT');
  });
});
