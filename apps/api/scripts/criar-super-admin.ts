/**
 * Cria o primeiro Super Admin de uma instalação nova.
 *
 *   pnpm super-admin:criar "Nome Completo" email@escola.exemplo
 *
 * A senha provisória aparece uma vez só, neste terminal, e tem de ser trocada
 * no primeiro acesso. Recusa se já houver um Super Admin.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { AuditoriaService } from '../src/auditoria/auditoria.service';
import { SenhaService } from '../src/auth/senha.service';
import { PrismaService } from '../src/comum/prisma/prisma.service';
import { RelogioService } from '../src/comum/relogio/relogio.service';
import {
  criarPrimeiroSuperAdmin,
  PrimeiroSuperAdminRecusado,
} from '../src/usuarios/primeiro-super-admin';

/** O .env fica na raiz do repositório, como em `app.module.ts`. */
const CAMINHO_DO_ENV = join(__dirname, '..', '..', '..', '.env');

async function main(): Promise<void> {
  if (existsSync(CAMINHO_DO_ENV)) {
    process.loadEnvFile(CAMINHO_DO_ENV);
  }

  const [nome = '', email = ''] = process.argv.slice(2);
  const prisma = new PrismaService();

  try {
    const criado = await criarPrimeiroSuperAdmin(
      prisma,
      new AuditoriaService(prisma, new RelogioService()),
      new SenhaService(),
      { nome, email },
    );
    console.log(`Super Admin criado: ${criado.email}`);
    console.log(`Senha provisória:   ${criado.senhaProvisoria}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((erro: unknown) => {
  console.error(erro instanceof PrimeiroSuperAdminRecusado ? erro.message : erro);
  process.exitCode = 1;
});
