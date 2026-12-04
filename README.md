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
| Node | >= 24.7 (o hash de senha usa `crypto.argon2`) |
| Pacotes | pnpm 10 (`corepack enable` resolve) |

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
pnpm install                    # na raiz: é workspace pnpm; já roda o prisma generate
docker compose up -d            # Postgres 16 na 5432
pnpm exec prisma migrate deploy # aplica as migrations
pnpm exec prisma db seed        # popula (idempotente)
pnpm dev                        # http://localhost:3333/api/v1
```

Tudo roda **da raiz**, nunca de `apps/api` — o `package.json` da raiz é quem
aponta o schema e o seed, e os scripts dele delegam para a API. O repositório é
**só pnpm**: não rode `npm install`, ele recria um `package-lock.json` que não
deve voltar.

## Verificar

```bash
pnpm build                    # sem warning
pnpm test                     # 586 unitários
pnpm test:e2e                 # 438 e2e, exigem o Postgres no ar
```

Os e2e rodam em série (`maxWorkers: 1`) porque compartilham o banco.

## Produção

Dois caminhos:

- **VPS** com Docker Compose e Caddy. O passo a passo, com backup e
  restauração, está em [`docs/implantacao.md`](docs/implantacao.md).
- **Render** (API e Postgres, pelo `render.yaml`) com o frontend na **Vercel**:
  [`docs/implantacao-render.md`](docs/implantacao-render.md).

## Anexos

Os arquivos enviados em `POST /uploads` são gravados na pasta de `UPLOADS_DIR`
(padrão: `uploads/` na raiz, fora do git). O banco guarda só o registro.

```bash
pnpm uploads:conferir         # compara banco e pasta; só lê
```

**Em produção, essa pasta precisa de backup junto com o banco.** O que fazer,
passo a passo, está em
[`docs/pendencias-tecnicas.md`](docs/pendencias-tecnicas.md), item 14.

## Contas do seed

O login vai no campo `identificador`: **e-mail** para a gestão, **matrícula**
para o aluno — a escola é uma ETEC e não tem caixa postal para dar ao aluno.

| Papel | Identificador | Senha |
|---|---|---|
| `SUPER_ADMIN` | `super.admin@pidge.local` | `Pidge@2026` |
| `ADMIN` | `admin@pidge.local` | `Pidge@2026` |
| `GREMIO` | `gremio@pidge.local` | `Pidge@2026` |
| `ALUNO` (30) | `20260001` … `20260030` | `Aluno@2026` |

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
   ├─ agenda/       # fan-out, agenda do aluno, dispensas, export ICS
   ├─ conflitos/    # detecção, dry-run, reavaliação, convivência autorizada
   ├─ autorizacoes/ # fila do Super Admin para os comunicados do grêmio
   ├─ uploads/      # anexos: envio, download autenticado, armazenamento em disco
   ├─ notificacoes/ # avisos dentro do sistema, por polling
   ├─ auditoria/    # log das escritas sensíveis e consulta do Super Admin
   ├─ dashboard/    # painel por papel
   ├─ relatorios/   # participantes, exportação CSV/XLSX e métricas
   ├─ manutencao/   # rotina de hora em hora: fim da exibição, limpeza, retenção
   └─ comum/        # prisma, erros de domínio, paginação, relógio
docs/
```

## Trabalhando em mais de uma pessoa

`git pull` antes de começar, uma branch por tarefa
(`tarefa-6-agenda-do-aluno`), e **atualize o `HANDOFF.md` ao terminar** — é por
ele que a próxima pessoa descobre onde você parou.
