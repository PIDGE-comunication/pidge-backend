import { Papel, PrismaClient } from '@prisma/client';
import { isEmail } from 'class-validator';

import { AuditoriaService } from '../auditoria/auditoria.service';
import { SenhaService } from '../auth/senha.service';

/** Erro de uso do comando: a mensagem vai para o terminal, sem stack. */
export class PrimeiroSuperAdminRecusado extends Error {}

/** Um número qualquer, fixo: serializa duas execuções simultâneas do comando. */
const TRAVA = 7_433_401;

/**
 * Cria o primeiro Super Admin de uma instalação nova (decidido em 01/12/2026).
 * Os seguintes nascem por `POST /usuarios`; por isso recusa se já houver um,
 * mesmo desativado — senão o comando seria um atalho para virar Super Admin.
 *
 * O log tem ator nulo: ninguém se autenticou, quem agiu foi o servidor.
 */
export async function criarPrimeiroSuperAdmin(
  prisma: PrismaClient,
  auditoria: AuditoriaService,
  senhas: SenhaService,
  dados: { nome: string; email: string },
): Promise<{ email: string; senhaProvisoria: string }> {
  const nome = dados.nome.trim();
  const email = dados.email.trim().toLowerCase();

  if (nome === '') {
    throw new PrimeiroSuperAdminRecusado('Informe o nome.');
  }
  if (!isEmail(email)) {
    throw new PrimeiroSuperAdminRecusado('Informe um e-mail válido.');
  }

  const senhaProvisoria = senhas.gerarSenhaProvisoria();
  const senhaHash = await senhas.gerarHash(senhaProvisoria);

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRAVA}::bigint)`;

    const existentes = await tx.usuario.count({
      where: { papel: Papel.SUPER_ADMIN, deletadoEm: null },
    });
    if (existentes > 0) {
      throw new PrimeiroSuperAdminRecusado(
        'Já existe um Super Admin. Crie os próximos pelo sistema.',
      );
    }

    const emUso = await tx.usuario.count({ where: { email } });
    if (emUso > 0) {
      throw new PrimeiroSuperAdminRecusado('Este e-mail já está em uso.');
    }

    const { id } = await tx.usuario.create({
      data: {
        nome,
        email,
        senhaHash,
        papel: Papel.SUPER_ADMIN,
        precisaTrocarSenha: true,
      },
      select: { id: true },
    });

    await auditoria.registrar(
      {
        acao: 'USUARIO_CRIADO',
        entidade: 'Usuario',
        entidadeId: id,
        atorId: null,
        depois: { nome, email, papel: Papel.SUPER_ADMIN },
      },
      tx,
    );
  });

  return { email, senhaProvisoria };
}
