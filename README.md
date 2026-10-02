# Pidge — API

**Pidge** (Plataforma Integrada de Divulgação e Gestão Escolar) é a plataforma de
comunicados de uma escola de ensino médio com técnico integrado. Gestores
publicam comunicados direcionados a segmentos da escola; alunos os leem e os
registram em uma agenda pessoal.

Este repositório é **só a API**. O frontend Next.js fica em repositório separado.

| | |
|---|---|
| API | NestJS 11 + TypeScript (`strict`) |
| ORM | Prisma 6 (fixado no 6.x) |
| Banco | PostgreSQL 16 |
| Testes | Jest (unit) + Supertest (e2e) |
| Node | >= 22 |

---

## Por onde começar

Nesta ordem, antes de escrever qualquer linha:

1. **[`HANDOFF.md`](HANDOFF.md)** — o que está pronto, o que falta, o próximo
   passo e as armadilhas que já morderam alguém. É o documento de estado.
2. **[`docs/pidge-especificacao-api.md`](docs/pidge-especificacao-api.md)** — a
   fonte da verdade do domínio e da API. Regra de negócio que não está aqui não
   existe: pergunte, não invente.
3. **[`CLAUDE.md`](CLAUDE.md)** — convenções obrigatórias e as regras de ouro.
   Vale para humano e para agente.
4. **[`docs/pendencias-tecnicas.md`](docs/pendencias-tecnicas.md)** — decisões
   adiadas e o que espera resposta do dono do projeto.

## Subir do zero

```bash
cp .env.example .env          # preencha, principalmente JWT_SECRET
npm install                   # na raiz: é npm workspaces
docker compose up -d          # Postgres 16 na 5432
npx prisma migrate deploy     # aplica as migrations
npx prisma db seed            # popula (idempotente)
npm run dev -w apps/api       # http://localhost:3333/api/v1
```

Os comandos `npx prisma …` rodam **da raiz**, nunca de `apps/api` — o
`package.json` da raiz é quem aponta o schema e o seed.

## Verificar

```bash
npm run build -w apps/api     # sem warning
npm run test -w apps/api      # 292 unitários
npm run test:e2e -w apps/api  # 202 e2e, exigem o Postgres no ar
```

Os e2e rodam em série (`maxWorkers: 1`) porque compartilham o banco.

## Contas do seed

O login vai no campo `identificador`: **e-mail** para a gestão, **matrícula**
para o aluno — a escola é uma ETEC e não tem caixa postal para dar ao aluno.

| Papel | Identificador | Senha |
|---|---|---|
| `SUPER_ADMIN` | `super.admin@pidge.local` | `Pidge@2026` |
| `ADMIN` | `admin@pidge.local` | `Pidge@2026` |
| `GREMIO` | `gremio@pidge.local` | `Pidge@2026` |
| `ALUNO` (30) | `2026001` … `2026030` | `Aluno@2026` |

## Estrutura

```
apps/api/
├─ prisma/          # schema, migrations e seed
└─ src/
   ├─ auth/         # login, refresh, guards, troca de senha
   ├─ usuarios/     # CRUD, importação em lote, entregas pendentes
   ├─ cursos/
   ├─ anos-letivos/ # virada de ano
   ├─ comunicados/  # CRUD, publicação, state machine, segmentação
   ├─ agenda/       # fan-out, agenda do aluno, dispensas, export .ics
   ├─ comum/        # prisma, erros de domínio, paginação, relógio
   └─ conflitos/ autorizacoes/ notificacoes/ uploads/ auditoria/ dashboard/
                   # ainda cascas vazias
docs/
```

## Trabalhando em mais de uma pessoa

`git pull` antes de começar, uma branch por tarefa
(`tarefa-6-agenda-do-aluno`), commits no padrão
[Conventional Commits](https://www.conventionalcommits.org/pt-br/) (`feat:`,
`fix:`, `test:`, `docs:`…), e **atualize o `HANDOFF.md` ao terminar** — é por
ele que a próxima pessoa descobre onde você parou.
