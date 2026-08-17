# Pidge — Handoff

Estado do backend e o que falta. Escrito para quem chega agora, com ou sem
assistente de IA.

**Última atualização:** 2026-08-17 · commit `fb7402f` · branch `main`

---

## 1. Antes de escrever qualquer linha

1. Leia **`docs/pidge-especificacao-api.md`** por completo. É a fonte da verdade
   do domínio e da API. Não improvise regra de negócio que não esteja lá.
2. Leia **`CLAUDE.md`** — convenções obrigatórias e as regras de ouro.
3. Leia **`docs/pendencias-tecnicas.md`** — decisões adiadas, armadilhas e o que
   está esperando decisão do dono do projeto.

> ⚠️ O `CLAUDE.md` aponta para `docs/especificacao-api.md`, mas o arquivo se
> chama `docs/pidge-especificacao-api.md`. Ele também descreve um `apps/web` que
> não existe neste repositório — o frontend fica em repositório separado.

---

## 2. Subir do zero

```bash
cp .env.example .env          # e preencha, principalmente JWT_SECRET
npm install                   # na raiz, é npm workspaces
docker compose up -d          # Postgres 16 na 5432
npx prisma migrate dev        # aplica as migrations
npx prisma db seed            # popula (idempotente, pode rodar duas vezes)
npm run dev -w apps/api       # API em http://localhost:3333/api/v1
```

Todos os comandos `npx prisma …` rodam **da raiz**, não de `apps/api` — o
`package.json` da raiz aponta o schema e o seed.

### Verificação

```bash
npm run build -w apps/api     # deve passar sem warning
npm run test -w apps/api      # 172 unitários
npm run test:e2e -w apps/api  # 127 e2e, exigem Postgres no ar
```

Os e2e rodam **em série** (`maxWorkers: 1`) porque compartilham o banco. Eles
criam os próprios dados e limpam no fim; se algum falhar no meio, pode sobrar
lixo com e-mail `@pidge.test` e curso com sigla começando em `ZZ`.

### Contas do seed

| Papel | E-mail | Senha |
|---|---|---|
| `SUPER_ADMIN` | `super.admin@pidge.local` | `Pidge@2026` |
| `ADMIN` | `admin@pidge.local` | `Pidge@2026` |
| `GREMIO` | `gremio@pidge.local` | `Pidge@2026` |
| `ALUNO` (30) | `2026001@aluno.pidge.local` … `2026030@…` | `Aluno@2026` |

O aluno `2026001` nasce com `precisaTrocarSenha: true`, para exercitar o primeiro
acesso. Os outros entram direto.

O seed também cria 3 cursos (DS, ADM, ENF), o ano letivo 2026 como corrente e 6
comunicados publicados — dois deles **propositalmente sobrepostos**, para servir
de fixture da detecção de conflito da tarefa 7. Não "conserte" os horários.

---

## 3. Ordem de implementação (§11 da especificação)

- [x] **1. Schema Prisma + migrations + seed**
- [x] **2. `auth` completo** — login, refresh, guards, troca de senha obrigatória
- [x] **3. `usuarios` + `cursos` + importação em lote**
- [x] **3.5. Ano letivo, virada de ano e fila de credenciais** *(não está na §11; nasceu das decisões da §10)*
- [x] **4. `comunicados` CRUD + `segmentacao.service` + `POST /segmentos/previa`**
- [ ] **5. Publicação + fan-out de agenda** *(sem conflito ainda)*
- [ ] **6. `agenda` do aluno + dispensas**
- [ ] **7. `conflitos`** — detecção, dry-run, publicação forçada, reavaliação
- [ ] **8. `autorizacoes` do grêmio**
- [ ] **9. `notificacoes` + `auditoria` + `dashboard`**
- [ ] **10. Relatórios de participantes e exportações**

Fora da §11, mas necessário: **`uploads` (§5.5)**. Ver seção 6.

> A §11 termina dizendo: *"Cada etapa deve sair com testes e2e das rotas do
> módulo antes de seguir para a próxima."* Isso foi seguido até aqui — mantenha.

---

## 4. Rotas

### `/auth` (§5.1) — completo

- [x] `POST /auth/login`
- [x] `POST /auth/refresh`
- [x] `POST /auth/logout`
- [x] `GET /auth/eu`
- [x] `POST /auth/trocar-senha`
- [x] `POST /auth/senha/esqueci`
- [x] `POST /auth/senha/redefinir`

### `/usuarios` (§5.2) — completo, tudo restrito a `SUPER_ADMIN`

- [x] `GET /usuarios` — filtros de papel, curso, série, turno, status e busca
- [x] `GET /usuarios/:id`
- [x] `POST /usuarios`
- [x] `POST /usuarios/importar` — CSV e XLSX
- [x] `GET /usuarios/importar/modelo`
- [x] `PATCH /usuarios/:id`
- [x] `PATCH /usuarios/:id/credenciais`
- [x] `POST /usuarios/:id/resetar-senha`
- [x] `PATCH /usuarios/:id/status`
- [x] `DELETE /usuarios/:id` — soft delete com anonimização de e-mail
- [x] `GET /usuarios/:id/agenda` — responde vazio até o fan-out existir
- [x] `GET /usuarios/entregas-pendentes` *(fora da §5.2 — ver seção 5)*
- [x] `POST /usuarios/entregas-pendentes/:id/concluir` *(idem)*

### `/cursos` e `/segmentos` (§5.3) — completo

- [x] `GET /cursos`
- [x] `POST /cursos`
- [x] `PATCH /cursos/:id`
- [x] `DELETE /cursos/:id` — bloqueia com alunos vinculados
- [x] `POST /segmentos/previa`

### `/anos-letivos` — fora da especificação, ver seção 5

- [x] `GET /anos-letivos`
- [x] `GET /anos-letivos/corrente`
- [x] `POST /anos-letivos`
- [x] `PATCH /anos-letivos/:ano`
- [x] `POST /anos-letivos/:ano/tornar-corrente`

### `/comunicados` (§5.4)

- [x] `GET /comunicados` — escopo por papel
- [x] `GET /comunicados/meus`
- [x] `GET /comunicados/:id`
- [x] `POST /comunicados`
- [x] `PATCH /comunicados/:id`
- [x] `DELETE /comunicados/:id`
- [x] `POST /comunicados/:id/duplicar`
- [ ] `POST /comunicados/:id/publicar` — **tarefa 5**
- [ ] `POST /comunicados/:id/despublicar` — tarefa 5
- [ ] `POST /comunicados/:id/arquivar` — tarefa 5
- [ ] `POST /comunicados/verificar-conflitos` — tarefa 7
- [ ] `GET /comunicados/:id/conflitos` — tarefa 7

### Ainda não iniciados

- [ ] `/uploads` (§5.5)
- [ ] `/autorizacoes` (§5.6) — tarefa 8
- [ ] `/conflitos` (§5.7) — tarefa 7
- [ ] `/agenda` (§5.8) — tarefa 6
- [ ] `/comunicados/:id/participantes` e `/metricas` (§5.9) — tarefa 10
- [ ] `/notificacoes` (§5.10) — tarefa 9
- [ ] `/dashboard` e `/auditoria` (§5.11) — tarefa 9

Módulos NestJS já registrados no `AppModule`, mas ainda **vazios**: `agenda`,
`auditoria`, `autorizacoes`, `conflitos`, `dashboard`, `notificacoes`,
`uploads`.

---

## 5. Decisões já tomadas — **não refazer**

Estas foram decididas com o dono do projeto. Mudar qualquer uma exige falar com
ele antes.

- [x] **Histórico de matrícula em vez de `anoLetivo` solto.** `PerfilAluno` tem
      uma linha por aluno **por ano letivo**. Isso é o que faz repetência
      funcionar: o mesmo aluno pode estar em `PRIMEIRO` em 2026 e em `PRIMEIRO`
      de novo em 2027. A matrícula acompanha a pessoa, não o ano.
- [x] **Ano letivo é tabela, não variável de ambiente.** Quem vira o ano em
      janeiro é a secretaria, pelo painel, não alguém com acesso ao servidor.
- [x] **A virada de ano acontece pela importação.** Reimportar a planilha com o
      `anoLetivo` novo cria as matrículas. O resultado tem quatro contadores:
      `criados`, `matriculados`, `ignorados`, `erros`. *(Isso diverge do formato
      documentado na §5.2, que só prevê três.)*
- [x] **Entrega de credenciais é pela fila do Super Admin, não por e-mail.** A
      escola é uma ETEC; o e-mail é do Centro Paula Souza, em Microsoft 365, com
      SPF `-all`. O servidor da escola **não pode** enviar como
      `@cps.sp.gov.br` — seria rejeitado, não só marcado como spam. Detalhes e a
      consulta de DNS estão em `docs/pendencias-tecnicas.md`, item 2.
- [x] **Prisma fixado em 6.x.** O 7 removeu `url` do `datasource` e exige driver
      adapter; o schema da especificação não compila nele.
- [x] **`Anexo.comunicadoId` é nulável** — a §5.5 cria o upload antes de
      vinculá-lo.
- [x] **`SolicitacaoAutorizacao` sem `@unique` em `comunicadoId`**, para
      preservar o histórico de solicitações canceladas e recusadas.
- [x] **`Sessao` e `RedefinicaoDeSenha`** existem porque a §4 promete refresh
      revogável e a §5.1 promete redefinição por token.
- [x] **Política de senha:** mínimo de 8 caracteres, sem outra exigência.
- [x] **`/auth/eu`, `/auth/logout` e `/auth/trocar-senha`** são liberadas para
      quem está com senha provisória. A leitura literal da tabela 4.1 prenderia o
      usuário sem conseguir nem sair da conta.

---

## 6. Em aberto — **precisa de decisão do dono do projeto**

- [ ] **Aprovar os dez códigos de erro fora da tabela 4.1.** É o item mais
      urgente: são contrato com o frontend. Estão isolados em
      `CODIGOS_ADICIONAIS` (`src/comum/erros/codigos-de-erro.ts`) e listados em
      `docs/pendencias-tecnicas.md`, item 7.
- [ ] **Refletir na especificação** o contador `matriculados` da importação.
- [ ] **`POST /uploads` (§5.5) não existe** e a §11 não lhe dá um passo próprio.
      O `anexosIds` do comunicado já valida e vincula anexo órfão, mas nada cria
      anexo ainda. Decidir em que tarefa entra.
- [ ] **Pedido ao CPS** para liberar envio de e-mail (registro no Entra ID com
      `Mail.Send`, via Microsoft Graph). Se sair, é trocar o `useClass` do
      `EntregaModule`. O sistema funciona sem isso.
- [ ] **Itens 1, 4, 5 e 6 da §10** continuam sem decisão: aluno com dois cursos,
      notificações em tempo real, conflito de local, e retenção de
      justificativas.

---

## 7. Armadilhas conhecidas

Coisas que já morderam. Leia antes de mexer nas áreas correspondentes.

1. **`OR: [{}]` no Prisma não casa com nada** — é o oposto de "todos". Segmento
   de escola inteira é `(null, null, null)` e produz cláusula vazia. Isso zerava
   o caso mais comum do sistema. **Use sempre
   `SegmentacaoService.filtroDeMatriculas`** em vez de remontar o filtro à mão —
   o fan-out (tarefa 5) e a detecção de conflito (tarefa 7) vão precisar dele.
2. **"Exatamente um ano letivo corrente" é garantido pelo service, não pelo
   banco.** Exigiria índice único parcial, que o Prisma não declara.
   `AnosLetivosService` é o único escritor autorizado da coluna `corrente`.
3. **Na importação, quem decide se pode matricular é o papel da conta, não o da
   linha da planilha.** Uma planilha marcando `ALUNO` no e-mail de um gestor não
   pode matricular o gestor.
4. **`Comunicado.autor` é relação obrigatória sem `onDelete`**, o que no Prisma
   significa `Restrict`. Apagar usuário antes dos comunicados dele falha — a
   limpeza dos testes já trata isso, em `test/ambiente.ts`.
5. **O `PolicyGuard` da §4 foi implementado como *service*, não como guard**
   (`ComunicadoPolicyService`). Toda regra depende do recurso já carregado; um
   guard exigiria buscar o comunicado duas vezes por requisição. É divergência
   de forma, não de efeito. O caminho de refatoração está documentado.
6. **`exceljs` traz `uuid@8.3.2`, que tem advisory moderado.** Não é alcançável
   aqui: a falha exige o argumento `buf` em `uuid` v3/v5/v6, e o exceljs só chama
   `v4()` sem argumentos, num caminho de escrita que nunca executamos. Tentativa
   de `overrides` no npm não pegou.

---

## 8. Como trabalhar aqui

As regras completas estão no `CLAUDE.md`. As que mais aparecem na prática:

- **Não invente regra de negócio.** Se a especificação não cobre o caso, pare e
  pergunte. Não escolha "o mais razoável".
- **Não altere o schema Prisma sem avisar.**
- **Não instale dependência nova sem justificar** em uma linha.
- **Um módulo por vez**, na ordem da §11.
- **Teste antes de dizer que terminou.** Rode `npm run test` e `npm run build` e
  reporte a saída real, não a esperada.
- **Vocabulário de domínio em português** (`Comunicado`, `SegmentoAlvo`,
  `ItemAgenda`, `nivel`, `turno`, `serie`), **termos de framework em inglês**
  (`Controller`, `Service`, `Module`, `Guard`, `Dto`). Nada de
  `ComunicadoRepositorio` nem de `NoticeService`.
- **Arquivos em `kebab-case`**, classes em `PascalCase`, rotas e query params em
  português `kebab-case`, colunas do banco em `snake_case` via `@map`.
- **`strict: true`, `any` proibido.** Use `unknown` e refine.
- **Nunca lance `HttpException` genérica** — use as exceções de
  `src/comum/erros/`, que carregam o `codigo` da tabela 4.1.
- **Datas sempre em UTC no banco**, convertidas para `America/Sao_Paulo` só na
  borda. Não use `new Date()` em regra de negócio testável — injete o
  `RelogioService`.

### Próximo passo natural

**Tarefa 5: publicação + fan-out de agenda.** O fluxo está descrito na §6.2 da
especificação. As peças já prontas que ela consome:

- `ComunicadoStateService` — a tabela de transições da §6.1, com
  `RASCUNHO → PUBLICADO` e `AUTORIZADO → PUBLICADO` já mapeadas.
- `SegmentacaoService.resolverPublicoAlvo()` — devolve os ids dos alunos
  atingidos, já filtrando por ano letivo e ignorando conta desativada.
- `AnosLetivosService.anoCorrente()`.

Nesta tarefa, a §6.2 pede **apenas** o caminho sem conflito (passos 1, 2, 4a e a
transação do 4c sem o registro de `Conflito`). A detecção de conflito é a tarefa
7. A §2.4 é explícita: fan-out em escrita, `ItemAgenda` com status `CONFIRMADO`
para cada aluno do público-alvo, dentro de uma transação — **não** implemente
fan-out on-read.
