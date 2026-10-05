# Pidge — Contexto do projeto

> Este arquivo é lido automaticamente pelo agente em toda sessão. Mantenha-o curto e atualizado.
> Se você usa Codex, salve uma cópia idêntica como `AGENTS.md`.

## O que é

Pidge (Plataforma Integrada de Divulgação e Gestão Escolar) — plataforma de comunicados para uma escola de ensino médio com técnico integrado. Gestores publicam comunicados direcionados a segmentos da escola; alunos os leem e registram em uma agenda pessoal.

**A especificação completa está em `docs/pidge-especificacao-api.md`. Ela é a fonte da verdade.** Leia antes de qualquer tarefa e não improvise regra de negócio que não esteja lá.

## Stack

| Camada | Tecnologia |
|---|---|
| API | NestJS + TypeScript |
| ORM | Prisma |
| Banco | PostgreSQL 16 |
| Web | Next.js (App Router) + TypeScript |
| Estilo | Tailwind CSS + CSS Modules |
| Testes | Jest (unit) + Supertest (e2e) |

## Estrutura

```
pidge/
├─ apps/
│  ├─ api/    # NestJS
│  └─ web/    # Next.js (já existe, hoje com mocks)
├─ docs/
│  └─ pidge-especificacao-api.md
└─ docker-compose.yml
```

## Convenções obrigatórias

**Idioma.** Vocabulário de domínio em português: `Comunicado`, `SegmentoAlvo`, `ItemAgenda`, `Conflito`, `nivel`, `turno`, `serie`. Termos técnicos de framework em inglês: `Controller`, `Service`, `Module`, `Guard`, `Dto`, `Repository`. Não misture — nada de `ComunicadoRepositorio` nem de `NoticeService`.

**Nomenclatura.** Arquivos em `kebab-case` (`comunicado-state.service.ts`). Classes em `PascalCase`. Rotas e query params em português, `kebab-case` (`/comunicados/:id/solicitar-autorizacao`, `?ordenarPor=`). Colunas do banco em `snake_case` via `@map`.

**TypeScript.** `strict: true`. `any` é proibido — use `unknown` e refine. Nada de non-null assertion (`!`) fora de testes.

**DTOs.** Todo endpoint tem DTO de entrada validado por `class-validator` e tipo de saída explícito. `ValidationPipe` global com `whitelist: true, forbidNonWhitelisted: true, transform: true`.

**Prisma.** Um único `PrismaService` injetável. Nenhum controller toca no Prisma direto — só services. Toda escrita que envolva mais de uma tabela roda em `$transaction`.

**Datas.** Persistir sempre em UTC. Converter para `America/Sao_Paulo` apenas na borda (DTO de saída). Nunca usar `new Date()` dentro de regra de negócio testável — injetar um `RelogioService`.

**Erros.** Nunca lançar `HttpException` genérica. Usar as exceções de domínio de `src/comum/erros/`, que carregam o `codigo` da tabela 4.1 da especificação.

**Frontend.** CSS sempre em `.module.css` — nunca styled-components, nunca CSS global fora de `globals.css`. Route groups entre parênteses. Design editorial já definido: Playfair Display (títulos) + Liberation Sans (corpo), laranja `#E8620A` / `#F97316`.

## Regras de ouro

1. **Não invente regra de negócio.** Se a especificação não cobre um caso, pare e pergunte. Não escolha "o mais razoável".
2. **Não altere o schema Prisma sem avisar.** Se uma tarefa exigir campo novo, explique por quê e espere confirmação.
3. **Não instale dependência nova sem justificar** em uma linha. Prefira o que já vem no NestJS.
4. **Não mexa em arquivo fora do escopo da tarefa.** Se notar um bug adjacente, aponte no fim da resposta em vez de corrigir por conta.
5. **Um módulo por vez.** Só avance para o próximo item da ordem de implementação (seção 11 da especificação) quando eu pedir.
6. **Teste antes de dizer que terminou.** Rode `pnpm test` e `pnpm build` e reporte a saída real, não a esperada.

## Comandos

```bash
docker compose up -d          # sobe o Postgres
pnpm install                  # workspace pnpm; não use npm
pnpm dev                      # API em :3333
pnpm exec prisma migrate dev  # cria migration
pnpm exec prisma studio       # inspeciona o banco
pnpm build                    # build da API
pnpm test                     # unit
pnpm test:e2e                 # e2e
pnpm uploads:conferir         # compara anexos do banco com a pasta de uploads
```

Tudo roda da raiz. Exige Node >= 24.7 (o hash de senha usa `crypto.argon2`).

## Como me responder

Ao terminar uma tarefa, entregue nesta ordem:
1. Lista dos arquivos criados/alterados, um por linha, com uma frase do que cada um faz.
2. Decisões que você tomou e que não estavam explícitas na especificação.
3. Saída real dos comandos de teste/build.
4. O que ficou pendente ou precisa da minha decisão.

Sem resumo do código que eu acabei de ver no diff.
