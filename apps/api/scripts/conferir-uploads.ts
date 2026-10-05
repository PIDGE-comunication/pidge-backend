/**
 * Confere se o banco e a pasta de uploads contam a mesma história.
 *
 *   pnpm uploads:conferir        (a partir da raiz do repositório)
 *
 * Só lê; não apaga nem corrige nada. Sai com código 1 se houver anexo sem
 * arquivo, para poder entrar em rotina de backup. Rode depois de restaurar um
 * backup: banco e pasta são restaurados separadamente e podem não ser do mesmo
 * momento. Ver docs/pendencias-tecnicas.md, item 14.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';

import {
  ArmazenamentoEmDisco,
  resolverPastaDeUploads,
} from '../src/uploads/armazenamento-em-disco.service';
import { conferirUploads } from '../src/uploads/conferencia';

/** O .env fica na raiz do repositório, como em `app.module.ts`. */
const CAMINHO_DO_ENV = join(__dirname, '..', '..', '..', '.env');

async function main(): Promise<void> {
  if (existsSync(CAMINHO_DO_ENV)) {
    process.loadEnvFile(CAMINHO_DO_ENV);
  }

  const config = new ConfigService();
  const prisma = new PrismaClient();

  try {
    const anexos = await prisma.anexo.findMany({
      select: { id: true, nomeArquivo: true, comunicadoId: true },
      orderBy: { nomeArquivo: 'asc' },
    });

    const resultado = await conferirUploads(
      anexos,
      new ArmazenamentoEmDisco(config),
    );

    console.log(
      `Pasta: ${resolverPastaDeUploads(config.get<string>('UPLOADS_DIR'))}`,
    );
    console.log(`Anexos no banco:   ${String(resultado.totalDeAnexos)}`);
    console.log(`Arquivos na pasta: ${String(resultado.totalDeArquivos)}`);

    if (resultado.arquivosSemAnexo.length > 0) {
      console.log(
        `\n${String(resultado.arquivosSemAnexo.length)} arquivo(s) sem anexo no banco — só ocupam espaço:`,
      );
      for (const chave of resultado.arquivosSemAnexo) {
        console.log(`  ${chave}`);
      }
    }

    if (resultado.anexosSemArquivo.length > 0) {
      console.log(
        `\n${String(resultado.anexosSemArquivo.length)} anexo(s) SEM ARQUIVO — não abrem:`,
      );
      for (const anexo of resultado.anexosSemArquivo) {
        const onde =
          anexo.comunicadoId === null
            ? 'órfão'
            : `comunicado ${anexo.comunicadoId}`;
        console.log(`  ${anexo.id}  ${anexo.nomeArquivo}  (${onde})`);
      }
      process.exitCode = 1;
      return;
    }

    console.log('\nNenhum anexo sem arquivo.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((erro: unknown) => {
  console.error(erro);
  process.exitCode = 1;
});
