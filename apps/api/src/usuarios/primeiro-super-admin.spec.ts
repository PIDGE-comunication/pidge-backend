import { PrismaClient } from '@prisma/client';

import {
  criarPrimeiroSuperAdmin,
  PrimeiroSuperAdminRecusado,
} from './primeiro-super-admin';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { SenhaService } from '../auth/senha.service';

function montar(superAdmins = 0, emailsEmUso = 0) {
  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    usuario: {
      count: jest
        .fn()
        .mockResolvedValueOnce(superAdmins)
        .mockResolvedValueOnce(emailsEmUso),
      create: jest.fn().mockResolvedValue({ id: 'uuid' }),
    },
  };
  const prisma = {
    $transaction: jest.fn((acao: (t: typeof tx) => Promise<unknown>) => acao(tx)),
  };
  const auditoria = { registrar: jest.fn().mockResolvedValue(undefined) };
  const senhas = {
    gerarSenhaProvisoria: () => 'PROVISORIA',
    gerarHash: jest.fn().mockResolvedValue('hash'),
  };
  const criar = (nome: string, email: string) =>
    criarPrimeiroSuperAdmin(
      prisma as unknown as PrismaClient,
      auditoria as unknown as AuditoriaService,
      senhas as unknown as SenhaService,
      { nome, email },
    );

  return { criar, tx, auditoria };
}

describe('criarPrimeiroSuperAdmin', () => {
  it('cria com troca de senha obrigatória e e-mail normalizado', async () => {
    const { criar, tx } = montar();

    await expect(criar(' Ana ', ' ANA@Escola.test ')).resolves.toEqual({
      email: 'ana@escola.test',
      senhaProvisoria: 'PROVISORIA',
    });
    expect(tx.usuario.create.mock.calls[0][0].data).toEqual({
      nome: 'Ana',
      email: 'ana@escola.test',
      senhaHash: 'hash',
      papel: 'SUPER_ADMIN',
      precisaTrocarSenha: true,
    });
  });

  it('audita na mesma transação, sem senha nem hash', async () => {
    const { criar, tx, auditoria } = montar();
    await criar('Ana', 'ana@escola.test');

    const [evento, transacao] = auditoria.registrar.mock.calls[0];
    expect(evento).toMatchObject({ acao: 'USUARIO_CRIADO', atorId: null });
    expect(JSON.stringify(evento)).not.toMatch(/PROVISORIA|hash/);
    expect(transacao).toBe(tx);
  });

  it.each([
    ['já existe Super Admin', montar(1), 'Ana', 'ana@escola.test'],
    ['e-mail em uso', montar(0, 1), 'Ana', 'ana@escola.test'],
    ['nome vazio', montar(), '  ', 'ana@escola.test'],
    ['e-mail inválido', montar(), 'Ana', 'ana'],
  ])('recusa: %s', async (_caso, { criar, tx }, nome, email) => {
    await expect(criar(nome, email)).rejects.toBeInstanceOf(
      PrimeiroSuperAdminRecusado,
    );
    expect(tx.usuario.create).not.toHaveBeenCalled();
  });
});
