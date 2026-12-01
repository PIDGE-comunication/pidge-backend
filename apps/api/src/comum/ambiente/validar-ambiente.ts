import { isAbsolute } from 'node:path';

type Ambiente = Readonly<Record<string, string | undefined>>;

const TAMANHO_MINIMO_DO_SEGREDO = 32;

/** Valores do `.env.example`: servem de lembrete, nunca de segredo. */
const MARCA_DE_EXEMPLO = /troque-/i;

const INTEIROS_POSITIVOS = [
  'API_PORT',
  'JWT_EXPIRACAO_MINUTOS',
  'REFRESH_EXPIRACAO_DIAS',
  'REDEFINICAO_SENHA_EXPIRACAO_MINUTOS',
] as const;

function origemHttpValida(valor: string, exigirHttps: boolean): boolean {
  try {
    const url = new URL(valor);
    const protocolos = exigirHttps ? ['https:'] : ['http:', 'https:'];
    // `origin` não tem barra final nem caminho; com eles o CORS não casa nunca.
    return protocolos.includes(url.protocol) && url.origin === valor;
  } catch {
    return false;
  }
}

/**
 * Lista o que impede a API de subir. Em produção é mais rígido: um segredo de
 * exemplo ou uma pasta de anexos relativa só apareceriam como problema depois.
 *
 * As mensagens nunca repetem o valor: elas vão para o log.
 *
 * Limites de tentativas e prazos da rotina ficam de fora de propósito: valor
 * inválido neles cai no padrão (§6.5).
 */
export function problemasDoAmbiente(ambiente: Ambiente): string[] {
  const problemas: string[] = [];
  const ler = (nome: string): string => (ambiente[nome] ?? '').trim();

  const modo = ler('NODE_ENV');
  if (!['', 'development', 'test', 'production'].includes(modo)) {
    // Um typo aqui desligaria o `secure` do cookie e as checagens abaixo.
    problemas.push('NODE_ENV deve ser development, test ou production.');
  }
  const producao = modo === 'production';

  const banco = ler('DATABASE_URL');
  if (!/^postgres(ql)?:\/\//.test(banco)) {
    problemas.push('DATABASE_URL deve ser uma URL postgresql://.');
  }

  const segredo = ler('JWT_SECRET');
  if (segredo === '') {
    problemas.push('JWT_SECRET é obrigatório.');
  }

  for (const nome of INTEIROS_POSITIVOS) {
    const bruto = ler(nome);
    if (bruto !== '' && !/^[1-9]\d*$/.test(bruto)) {
      problemas.push(`${nome} deve ser um inteiro positivo.`);
    }
  }

  const proxies = ler('PROXIES_CONFIAVEIS');
  if (proxies !== '' && !/^\d+$/.test(proxies)) {
    problemas.push('PROXIES_CONFIAVEIS deve ser um inteiro, zero ou mais.');
  }

  const origem = ler('CORS_ORIGIN');
  if ((origem !== '' || producao) && !origemHttpValida(origem, producao)) {
    problemas.push(
      `CORS_ORIGIN deve ser uma origem ${producao ? 'https' : 'http(s)'}://, sem caminho nem barra final.`,
    );
  }

  if (producao) {
    if (
      segredo !== '' &&
      (segredo.length < TAMANHO_MINIMO_DO_SEGREDO ||
        MARCA_DE_EXEMPLO.test(segredo))
    ) {
      problemas.push(
        `JWT_SECRET deve ser aleatório e ter ao menos ${String(TAMANHO_MINIMO_DO_SEGREDO)} caracteres em produção.`,
      );
    }
    if (MARCA_DE_EXEMPLO.test(banco)) {
      problemas.push('DATABASE_URL ainda usa a senha do .env.example.');
    }
    if (!isAbsolute(ler('UPLOADS_DIR'))) {
      problemas.push('UPLOADS_DIR deve ser um caminho absoluto em produção.');
    }
  }

  return problemas;
}

export function exigirAmbienteValido(ambiente: Ambiente): void {
  const problemas = problemasDoAmbiente(ambiente);

  if (problemas.length > 0) {
    throw new Error(
      `Configuração inválida; a API não vai subir:\n${problemas.map((p) => `  - ${p}`).join('\n')}`,
    );
  }
}
