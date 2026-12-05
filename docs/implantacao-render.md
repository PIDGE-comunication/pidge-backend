# Implantação no Render (API) + Vercel (frontend)

Alternativa à VPS de `docs/implantacao.md`. A API e o Postgres ficam no Render,
descritos em `render.yaml`. O frontend fica na Vercel e repassa `/api` para o
Render, então o navegador só fala com o domínio da Vercel. O cookie de login
continua sendo do mesmo site, como na VPS.

```
navegador ──> Vercel (Next.js) ──/api/*──> Render (API) ──> Render (Postgres)
                                                └──> disco: anexos
```

O caminho das seções 1 a 3 usa o `render.yaml`, com planos pagos (disco para os
anexos, pré-deploy e banco do Render). O que está no ar hoje, sem cartão de
crédito, é o da seção [Plano gratuito](#plano-gratuito-render--neon--vercel).

## 1. API e banco no Render

1. No painel do Render: **New → Blueprint**, escolha o repositório
   `pidge-backend` e a branch `main`. O Render lê o `render.yaml` e propõe o
   banco `pidge-banco` e o serviço `pidge-api`.
2. Ele pede `CORS_ORIGIN`. Use o endereço que o frontend vai ter na Vercel, com
   `https://` e sem barra no fim (por exemplo, `https://pidge.vercel.app`). Se
   ainda não souber, ponha um provisório e corrija no passo 3.
3. Confirme. O `JWT_SECRET` é gerado pelo Render; o `DATABASE_URL` vem do
   banco.
4. No primeiro deploy, o pré-deploy roda `prisma migrate deploy` antes da API
   subir. Se a migration falhar, o deploy para e nada muda.
5. Confira: `https://pidge-api.onrender.com/api/v1/saude` deve responder
   `{"status":"OK","banco":true}`. O endereço exato aparece no painel do
   serviço.

Os planos do `render.yaml` são pagos de propósito: o free não tem disco (os
anexos sumiriam a cada deploy) nem pré-deploy, e dorme quando fica parado.

## 2. Frontend na Vercel

1. **Add New → Project**, repositório `pidge-frontend`. A Vercel reconhece o
   Next.js e o pnpm sozinha.
2. Em **Environment Variables**, crie `API_URL` com o endereço do Render, sem
   barra no fim (por exemplo, `https://pidge-api.onrender.com`). Ele é lido no
   build: depois de mudar, faça um novo deploy.
3. Deploy. O endereço final do projeto é o `CORS_ORIGIN` da API: se for
   diferente do que você pôs no passo 1, corrija lá (**Environment** do
   `pidge-api`). Mudar variável no Render refaz o deploy.

## 3. Primeiro Super Admin

O comando roda da sua máquina, com Docker, direto no banco do Render:

1. No painel do `pidge-banco`, copie a **External Database URL**.
2. Na raiz deste repositório:

```bash
docker build --target ferramentas -t pidge-ferramentas .
docker run --rm -e DATABASE_URL='<External Database URL>' \
  pidge-ferramentas pnpm super-admin:criar "Nome Completo" email@exemplo.com
```

A senha provisória aparece uma vez só e tem de ser trocada no primeiro acesso.

> ⚠️ **Não rode o seed em produção.** Ele cria contas com senha publicada no
> README.

## 4. Atualizar

Cada push na `main` do `pidge-backend` faz deploy da API, e cada push na
`main` do `pidge-frontend` faz deploy do frontend. Quando uma mudança mexe na
API e no frontend juntos, faça o merge do backend primeiro: o frontend espera a
API da mesma época. Com disco, o deploy da API tem alguns segundos fora do ar
(o Render para a versão velha antes de subir a nova).

## 5. Conferir o IP do visitante

O limite de tentativas de login conta por IP, e o IP vem do cabeçalho
`X-Forwarded-For`. Entre a pessoa e a API há dois proxies, a Vercel e o do
Render, por isso `PROXIES_CONFIAVEIS` é `2`. Confira depois de subir:

1. Entre no Pidge pela Vercel.
2. Abra `/auditoria` e veja o IP do seu login.
3. Compare com o seu IP público (qualquer site de "qual é o meu IP").

Se aparecer um IP da Vercel ou do Render em vez do seu, ajuste
`PROXIES_CONFIAVEIS` no Render e confira de novo.

## 6. Backup

- **Banco:** o Postgres pago do Render tem backup próprio; confira a
  retenção do plano no painel do `pidge-banco`.
- **Anexos:** ficam no disco do serviço, fora do backup do banco. Os dois têm
  de ser guardados juntos, como na VPS (`docs/implantacao.md`, seção 3).

## 7. Limites

- **Uma instância só da API**, pelos mesmos motivos da VPS (limite de login em
  memória, anexos em disco, rotina de hora em hora). O `render.yaml` fixa
  `numInstances: 1`, e com disco o Render também não deixa escalar.
- **Sem região no Brasil.** O `render.yaml` usa `virginia`, a mais próxima.
  Cada chamada da API vai aos EUA e volta.
- **Endereço direto do Render.** A API também responde no endereço
  `onrender.com`, sem passar pela Vercel. Quem chama por ali pode mandar um
  `X-Forwarded-For` inventado e escapar do limite de login por IP.

## Plano gratuito (Render + Neon + Vercel)

É como o PIDGE está no ar: <https://pidge-ecru.vercel.app>. Nenhum dos três
pede cartão. O `render.yaml` não é usado; o serviço é criado à mão.

1. **Banco no Neon** (neon.com): projeto em AWS `us-east-1`. Copie a
   connection string **sem** *Connection pooling* (as migrations do Prisma
   precisam da conexão direta), terminando em `?sslmode=require`.
2. **Tabelas**, da sua máquina, com Docker, na raiz deste repositório:

   ```bash
   docker build --target ferramentas -t pidge-ferramentas .
   docker run --rm -e DATABASE_URL='<URL do Neon>' pidge-ferramentas pnpm exec prisma migrate deploy
   ```

3. **API no Render:** **New → Web Service**, repositório `pidge-backend`,
   branch `main`, linguagem Docker, instância **Free**, Health Check Path
   `/api/v1/saude`. Variáveis: `NODE_ENV=production`, `DATABASE_URL` (Neon),
   `JWT_SECRET` (aleatório, 32+ caracteres), `CORS_ORIGIN` (endereço da
   Vercel), `UPLOADS_DIR=/var/lib/pidge/uploads`, `API_PORT=3333`,
   `PORT=3333`, `PROXIES_CONFIAVEIS=2`.
4. **Frontend na Vercel:** como na seção 2.
5. **Primeiro Super Admin:** como na seção 3, com a URL do Neon.

O que o plano gratuito cobra:

- **Migrations à mão.** Não há pré-deploy: quando um merge trouxer migration
  nova, rode o passo 2 **antes** do merge.
- **Anexos temporários.** Sem disco persistente, um deploy ou reinício apaga
  os arquivos enviados (o registro no banco fica, e o download falha).
- **Hibernação.** A API dorme sem uso e o primeiro acesso leva cerca de 1
  minuto. Enquanto dorme, a rotina de hora em hora não roda; ela recupera o
  atraso na primeira execução depois de acordar.
