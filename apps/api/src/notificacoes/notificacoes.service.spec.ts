// O DTO é o primeiro import com decorator deste arquivo, e `@Type` precisa do
// polyfill já carregado. Nos outros specs quem o carrega é o `@nestjs/common`.
import 'reflect-metadata';

import { Papel, Prisma } from '@prisma/client';

import { ListarNotificacoesDto } from './dto/listar-notificacoes.dto';
import { NotificacoesService } from './notificacoes.service';
import type { ConteudoDaNotificacao } from './tipos';
import { ALVOS, LINKS } from './tipos';
import type { UsuarioAutenticado } from '../auth/tipos';
import { NotificacaoNaoEncontrada } from '../comum/erros/erros-de-dominio';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';

const AGORA = new Date('2026-09-01T12:00:00.000Z');
const ANTES = new Date('2026-08-20T09:00:00.000Z');
const ID = 'uuid-notificacao';

const USUARIO: UsuarioAutenticado = {
  id: 'uuid-usuario',
  nome: 'Fulano',
  email: 'fulano@pidge.test',
  matricula: null,
  papel: Papel.ADMIN,
  precisaTrocarSenha: false,
};

const CONTEUDO: ConteudoDaNotificacao = {
  tipo: 'CONFLITO_DETECTADO',
  titulo: 'Conflito de agenda',
  mensagem: 'Dois eventos no mesmo horário.',
  linkRelativo: '/conflitos?conflito=uuid',
  entidade: 'Conflito',
  entidadeId: 'uuid',
};

function clienteFalso() {
  return {
    notificacao: {
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    $transaction: jest
      .fn()
      .mockImplementation((consultas: Promise<unknown>[]) => Promise.all(consultas)),
  };
}

function montar() {
  const prisma = clienteFalso();
  const servico = new NotificacoesService(
    prisma as unknown as PrismaService,
    { agora: () => AGORA } as RelogioService,
  );

  return { servico, prisma };
}

describe('NotificacoesService.notificar', () => {
  it('cria uma notificação por destinatário, com a data do relógio', async () => {
    const { servico, prisma } = montar();
    prisma.notificacao.createMany.mockResolvedValue({ count: 2 });

    const criadas = await servico.notificar(['a', 'b'], CONTEUDO);

    expect(criadas).toBe(2);
    expect(prisma.notificacao.createMany).toHaveBeenCalledWith({
      data: [
        { usuarioId: 'a', ...CONTEUDO, criadoEm: AGORA },
        { usuarioId: 'b', ...CONTEUDO, criadoEm: AGORA },
      ],
    });
  });

  it('destinatário repetido recebe uma só: "os dois autores" pode ser um', async () => {
    const { servico, prisma } = montar();

    await servico.notificar(['a', 'a', 'b', 'a'], CONTEUDO);

    const { data } = (
      prisma.notificacao.createMany.mock.calls[0] as [{ data: { usuarioId: string }[] }]
    )[0];
    expect(data.map((linha) => linha.usuarioId)).toEqual(['a', 'b']);
  });

  it('sem destinatário, não toca no banco', async () => {
    const { servico, prisma } = montar();

    expect(await servico.notificar([], CONTEUDO)).toBe(0);
    expect(prisma.notificacao.createMany).not.toHaveBeenCalled();
  });

  it('escreve na transação de quem chamou', async () => {
    const { servico, prisma } = montar();
    const tx = clienteFalso();

    await servico.notificar(['a'], CONTEUDO, tx as unknown as Prisma.TransactionClient);

    expect(tx.notificacao.createMany).toHaveBeenCalled();
    expect(prisma.notificacao.createMany).not.toHaveBeenCalled();
  });
});

describe('NotificacoesService — leitura', () => {
  it('lista só as do próprio usuário, da mais nova para a mais antiga', async () => {
    const { servico, prisma } = montar();

    await servico.listar(new ListarNotificacoesDto(), USUARIO);

    expect(prisma.notificacao.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { usuarioId: USUARIO.id },
        orderBy: [{ criadoEm: 'desc' }, { id: 'asc' }],
      }),
    );
  });

  it('apenasNaoLidas filtra por lidaEm nulo', async () => {
    const { servico, prisma } = montar();
    const filtros = Object.assign(new ListarNotificacoesDto(), {
      apenasNaoLidas: true,
    });

    await servico.listar(filtros, USUARIO);

    expect(prisma.notificacao.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { usuarioId: USUARIO.id, lidaEm: null } }),
    );
  });

  it('a contagem é das não lidas do usuário', async () => {
    const { servico, prisma } = montar();
    prisma.notificacao.count.mockResolvedValue(4);

    expect(await servico.contarNaoLidas(USUARIO.id)).toEqual({ naoLidas: 4 });
    expect(prisma.notificacao.count).toHaveBeenCalledWith({
      where: { usuarioId: USUARIO.id, lidaEm: null },
    });
  });
});

describe('NotificacoesService — marcar como lida', () => {
  it('grava lidaEm na notificação do próprio usuário', async () => {
    const { servico, prisma } = montar();
    prisma.notificacao.findFirst.mockResolvedValue({ id: ID, lidaEm: null });

    await servico.marcarLida(ID, USUARIO);

    expect(prisma.notificacao.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: ID, usuarioId: USUARIO.id } }),
    );
    expect(prisma.notificacao.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: ID }, data: { lidaEm: AGORA } }),
    );
  });

  it('marcar de novo mantém a data da primeira leitura', async () => {
    const { servico, prisma } = montar();
    prisma.notificacao.findFirst.mockResolvedValue({ id: ID, lidaEm: ANTES });

    const lida = await servico.marcarLida(ID, USUARIO);

    expect(lida.lidaEm).toEqual(ANTES);
    expect(prisma.notificacao.update).not.toHaveBeenCalled();
  });

  it('inexistente, ou de outra pessoa, é o mesmo NOTIFICACAO_NAO_ENCONTRADA', async () => {
    const { servico, prisma } = montar();

    await expect(servico.marcarLida(ID, USUARIO)).rejects.toThrow(
      NotificacaoNaoEncontrada,
    );
    expect(prisma.notificacao.update).not.toHaveBeenCalled();
  });

  it('marcar todas mexe só nas não lidas do usuário e diz quantas eram', async () => {
    const { servico, prisma } = montar();
    prisma.notificacao.updateMany.mockResolvedValue({ count: 3 });

    expect(await servico.marcarTodasLidas(USUARIO)).toEqual({ marcadas: 3 });
    expect(prisma.notificacao.updateMany).toHaveBeenCalledWith({
      where: { usuarioId: USUARIO.id, lidaEm: null },
      data: { lidaEm: AGORA },
    });
  });

  it('por entidade, marca só as do usuário sobre aquela entidade', async () => {
    const { servico, prisma } = montar();

    await servico.marcarLidasDaEntidade(USUARIO.id, 'Conflito', 'uuid-c');

    expect(prisma.notificacao.updateMany).toHaveBeenCalledWith({
      where: {
        usuarioId: USUARIO.id,
        entidade: 'Conflito',
        entidadeId: 'uuid-c',
        lidaEm: null,
      },
      data: { lidaEm: AGORA },
    });
  });
});

describe('LINKS', () => {
  it('aponta para as rotas do front da §8', () => {
    expect(LINKS.comunicado('c')).toBe('/comunicados/c');
    expect(LINKS.participantes('c')).toBe('/comunicados/c/participantes');
    expect(LINKS.conflito('x')).toBe('/conflitos?conflito=x');
    expect(LINKS.autorizacao('a')).toBe('/autorizacoes/a');
    expect(LINKS.agenda()).toBe('/agenda');
  });
});

describe('ALVOS', () => {
  it('leva link e entidade juntos, para nunca divergirem', () => {
    expect(ALVOS.comunicado('c')).toEqual({
      linkRelativo: '/comunicados/c',
      entidade: 'Comunicado',
      entidadeId: 'c',
    });
    expect(ALVOS.participantes('c')).toEqual({
      linkRelativo: '/comunicados/c/participantes',
      entidade: 'Comunicado',
      entidadeId: 'c',
    });
    expect(ALVOS.agendaDoComunicado('c')).toEqual({
      linkRelativo: '/agenda',
      entidade: 'Comunicado',
      entidadeId: 'c',
    });
    expect(ALVOS.conflito('x')).toEqual({
      linkRelativo: '/conflitos?conflito=x',
      entidade: 'Conflito',
      entidadeId: 'x',
    });
    expect(ALVOS.autorizacao('a')).toEqual({
      linkRelativo: '/autorizacoes/a',
      entidade: 'SolicitacaoAutorizacao',
      entidadeId: 'a',
    });
  });
});
