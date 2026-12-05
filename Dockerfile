# Três alvos:
#   api          imagem final, só com o necessário para rodar (VPS, compose)
#   ferramentas  tem a CLI do Prisma e o ts-node: migrations e uploads:conferir
#   render       a api com a CLI do Prisma, para o pré-deploy do Render
#
# Debian slim, e não Alpine: o engine do Prisma é feito para glibc + OpenSSL.
FROM node:24-bookworm-slim AS base
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g pnpm@10.33.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/api/prisma/schema.prisma apps/api/prisma/

# O postinstall da raiz já roda o prisma generate.
FROM base AS ferramentas
RUN pnpm install --frozen-lockfile
COPY apps/api apps/api
RUN pnpm build

FROM base AS producao
ENV NODE_ENV=production
RUN pnpm install --frozen-lockfile --prod --ignore-scripts
# O client gerado mora dentro do pacote; --ignore-scripts não o gera.
COPY --from=ferramentas /app/node_modules/.pnpm/ /tmp/pnpm/
RUN set -e; \
  for origem in /tmp/pnpm/@prisma+client@*/node_modules/.prisma; do \
    destino="/app/node_modules/.pnpm/${origem#/tmp/pnpm/}"; \
    test -d "$(dirname "$destino")"; \
    rm -rf "$destino"; \
    cp -r "$origem" "$destino"; \
  done; \
  rm -rf /tmp/pnpm

FROM node:24-bookworm-slim AS api
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && install -d -o node -g node /var/lib/pidge/uploads
ENV NODE_ENV=production
WORKDIR /app
COPY --from=producao /app ./
COPY --from=ferramentas /app/apps/api/dist apps/api/dist
USER node
EXPOSE 3333
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3333/api/v1/saude').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
WORKDIR /app/apps/api
CMD ["node", "dist/main.js"]

# O render.yaml não escolhe alvo: o Render constrói o último estágio, por isso
# este fica no fim. O compose sempre diz o alvo e não muda.
#
# É a mesma api, mais duas coisas:
# - a CLI do Prisma e as migrations, para o preDeployCommand rodar
#   `prisma migrate deploy` (ele roda numa máquina à parte, sem o disco);
# - a partida por infra/render/iniciar.sh, que ajeita o dono do disco dos
#   anexos e só então roda a API como `node`.
FROM api AS render
USER root
COPY apps/api/prisma/migrations prisma/migrations
# A CLI na mesma versão do client que a API usa.
RUN npm install -g "prisma@$(node -p "require('/app/node_modules/@prisma/client/package.json').version")"   && npm cache clean --force
COPY infra/render/iniciar.sh /usr/local/bin/pidge-iniciar
RUN chmod 755 /usr/local/bin/pidge-iniciar
CMD ["pidge-iniciar"]
