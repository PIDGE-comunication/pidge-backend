# Pidge — Handoff

Estado do backend e o que falta. Escrito para quem chega agora, com ou sem
assistente de IA.

**Última atualização:** 2026-10-01 · branch `tarefa-6-agenda-do-aluno`, com a
tarefa 6 pronta e **ainda não mergeada em `main`** · próximo passo: **tarefa 6b,
uploads** — que começa por perguntas ao dono do projeto

---

## 1. Antes de escrever qualquer linha

1. Leia **`docs/pidge-especificacao-api.md`** por completo. É a fonte da verdade
   do domínio e da API. Não improvise regra de negócio que não esteja lá.
2. Leia **`CLAUDE.md`** — convenções obrigatórias e as regras de ouro.
3. Leia **`docs/pendencias-tecnicas.md`** — decisões adiadas, armadilhas e o que
   está esperando decisão do dono do projeto.

> ⚠️ O bloco de estrutura do `CLAUDE.md` ainda descreve um `apps/web` com o
> Next.js. Esse diretório **não existe aqui** — o frontend fica em repositório
> separado. Este repositório é só a API.

> ⚠️ **Mais de uma pessoa trabalha neste repositório.** Antes de começar, dê
> `git pull` e crie uma branch por tarefa (`tarefa-6-agenda-do-aluno`). Ao
> terminar, atualize este arquivo e a lista da seção 3 — é por ele que a próxima
> pessoa descobre onde você parou.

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
npm run test -w apps/api      # 292 unitários
npm run test:e2e -w apps/api  # 202 e2e, exigem Postgres no ar
```

Os três passaram em 2026-10-01, nestes números exatos. Se você clonou e algum
falha antes de você escrever qualquer linha, o problema é de ambiente (Postgres
fora do ar, `.env` incompleto, migrations não aplicadas) — não de código.

Os e2e rodam **em série** (`maxWorkers: 1`) porque compartilham o banco. Eles
criam os próprios dados e limpam no fim; se algum falhar no meio, pode sobrar
lixo com e-mail `@pidge.test` e curso com sigla começando em `ZZ`.

### Contas do seed

O login vai no campo `identificador`: e-mail para a gestão, **matrícula** para o
aluno. Os alunos do seed nascem sem e-mail, como os da escola.

| Papel | Identificador | Senha |
|---|---|---|
| `SUPER_ADMIN` | `super.admin@pidge.local` | `Pidge@2026` |
| `ADMIN` | `admin@pidge.local` | `Pidge@2026` |
| `GREMIO` | `gremio@pidge.local` | `Pidge@2026` |
| `ALUNO` (30) | `2026001` … `2026030` | `Aluno@2026` |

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
- [x] **5. Publicação + fan-out de agenda** *(sem conflito ainda)*
- [x] **6. `agenda` do aluno + dispensas** — sem notificação nem log de auditoria, que são da tarefa 9
- [ ] **6b. `uploads` (§5.5)**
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
- [x] `GET /usuarios/:id/agenda` — mesma serialização da agenda do aluno; traz também os registros de leitura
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
- [x] `POST /comunicados/:id/publicar` — sem detecção de conflito ainda
- [x] `POST /comunicados/:id/despublicar`
- [x] `POST /comunicados/:id/arquivar`
- [ ] `POST /comunicados/verificar-conflitos` — tarefa 7
- [ ] `GET /comunicados/:id/conflitos` — tarefa 7

### `/agenda` (§5.8) — completo, tudo restrito a `ALUNO`

- [x] `GET /agenda` — `de`/`ate` pela janela do evento, envelope da §4
- [x] `GET /agenda/proximos`
- [x] `GET /agenda/exportar.ics`
- [x] `POST /comunicados/:id/agenda`
- [x] `DELETE /comunicados/:id/agenda`
- [x] `POST /comunicados/:id/dispensa` — falta notificar o autor e gravar log (tarefa 9)
- [x] `DELETE /comunicados/:id/dispensa`
- [x] `POST /comunicados/:id/leitura`

### Ainda não iniciados

- [ ] `/uploads` (§5.5) — tarefa 6b
- [ ] `/autorizacoes` (§5.6) — tarefa 8
- [ ] `/conflitos` (§5.7) — tarefa 7
- [ ] `/comunicados/:id/participantes` e `/metricas` (§5.9) — tarefa 10
- [ ] `/notificacoes` (§5.10) — tarefa 9
- [ ] `/dashboard` e `/auditoria` (§5.11) — tarefa 9

Módulos NestJS já registrados no `AppModule`, mas ainda **vazios**: `auditoria`,
`autorizacoes`, `conflitos`, `dashboard`, `notificacoes`, `uploads`.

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
      `criados`, `matriculados`, `ignorados`, `erros` — os quatro já estão
      documentados na §5.2.
- [x] **Entrega de credenciais é pela fila do Super Admin, não por e-mail.** A
      escola é uma ETEC; o e-mail é do Centro Paula Souza, em Microsoft 365, com
      SPF `-all`. O servidor da escola **não pode** enviar como
      `@cps.sp.gov.br` — seria rejeitado, não só marcado como spam. Detalhes e a
      consulta de DNS estão em `docs/pendencias-tecnicas.md`, item 2.
- [x] **O aluno entra pela matrícula; o e-mail dele é opcional.** Decorrência da
      decisão acima: sem provedor de envio e sem caixa postal para o aluno, um
      e-mail obrigatório só faria a secretaria inventar mil endereços. A
      matrícula é única na escola, para sempre, e mora em `Usuario` — não em
      `PerfilAluno`, senão a rematrícula da virada de ano esbarraria no índice
      único. `POST /auth/login` e `/auth/senha/esqueci` recebem `identificador`,
      não `email`. Ver `docs/pendencias-tecnicas.md`, item 2b.
- [x] **Prisma fixado em 6.x.** O 7 removeu `url` do `datasource` e exige driver
      adapter; o schema da especificação não compila nele.
- [x] **`Anexo.comunicadoId` é nulável** — a §5.5 cria o upload antes de
      vinculá-lo.
- [x] **`SolicitacaoAutorizacao` sem `@unique` em `comunicadoId`**, para
      preservar o histórico de solicitações canceladas e recusadas.
- [x] **`Sessao` e `RedefinicaoDeSenha`** existem porque a §4 promete refresh
      revogável e a §5.1 promete redefinição por token.
- [x] **"Estar na agenda" é `automatico = true` ou `marcadoEm != null`.**
      Decidido em 21/09/2026 e escrito na **§5.8.1** da especificação.
      `POST /comunicados/:id/leitura` precisa criar `ItemAgenda` mesmo em
      comunicado `INFORMATIVO`, porque é lá que `lidoEm` mora — e a §2.3 mantém
      informativo fora da agenda. `marcadoEm` (migration
      `20260921174506_item_agenda_marcado_em`) separa "o aluno marcou" de "o
      aluno só leu". `POST /comunicados/:id/agenda` preenche; o `DELETE` zera
      sem apagar a linha, para não perder o `lidoEm`.
- [x] **`GET /agenda/exportar.ics` é montado à mão**, sem dependência nova. Seis
      campos de `VEVENT`. Os detalhes que o formato cobra — CRLF, UTC, escape,
      `UID` estável — estão em `docs/pendencias-tecnicas.md`, item 11.
- [x] **As lacunas da §5.8 foram fechadas em 01/10/2026** e viraram a
      **§5.8.2**: código novo `NIVEL_INCOMPATIVEL` (422) para ato de agenda no
      nível errado; `OPCIONAL` sem evento não se marca; `visao` é dica do front
      e não muda a consulta; `GET /agenda` é o envelope paginado da §4, com
      `de`/`ate` sobre a janela do evento; "próximo" é evento que ainda não
      terminou. O porquê de cada uma, e o que a implementação decidiu por conta
      própria, está em `docs/pendencias-tecnicas.md`, item 12.
- [x] **Commits em Conventional Commits** (`feat:`, `fix:`, `test:`, `docs:`…),
      em português, sem linha de co-autoria de assistente. Decidido em
      01/10/2026 e escrito no `CLAUDE.md`.
- [x] **Fan-out de agenda em escrita, nunca on-read.** É o que a §2.4 manda. A
      sincronização é idempotente e só mexe em item `automatico: true`: o que o
      aluno marcar por conta própria (tarefa 6) é dele. `despublicar` e `DELETE`
      limpam a agenda inteira; `arquivar` mantém, porque a §5.4 pede histórico.
- [x] **A agenda acompanha a transferência de turma.** `PATCH /usuarios/:id` que
      mude curso, série ou turno refaz os obrigatórios daquele ano letivo.
- [x] **Os 12 códigos de erro extras entraram na tabela 4.1.** Não existe mais
      `CODIGOS_ADICIONAIS` nem `erros-adicionais.ts`: é uma constante só e um
      arquivo só. Código novo entra na §4.1 **e** em `CODIGOS_DE_ERRO`, nessa
      ordem — o teste quebra se faltar a classe.
- [x] **Os seis pontos da §10 estão fechados** e a própria §10 registra cada
      decisão. Nenhum deles exige mudança de schema.
- [x] **`SegmentacaoService` ganhou módulo próprio** (`SegmentacaoModule`).
      `comunicados` precisa do fan-out para publicar e `agenda` precisa da
      segmentação para achar o público-alvo — sem separar, os dois módulos
      ficariam em ciclo.
- [x] **Política de senha:** mínimo de 8 caracteres, sem outra exigência.
- [x] **`/auth/eu`, `/auth/logout` e `/auth/trocar-senha`** são liberadas para
      quem está com senha provisória. A leitura literal da tabela 4.1 prenderia o
      usuário sem conseguir nem sair da conta.

---

## 6. Em aberto — **precisa de decisão do dono do projeto**

Em 17/08/2026 os pontos da §10 foram todos decididos, os códigos de erro
entraram na tabela 4.1 e a transferência de turma passou a refazer a agenda. O
que resta, em ordem de urgência:

- [ ] **Trocar a matrícula de alguém** (erro de digitação da secretaria) hoje só
      pelo banco: `PATCH /usuarios/:id/credenciais` só mexe no e-mail. Como a
      matrícula virou login, vale decidir se essa rota passa a aceitá-la. Não
      trava nada.
- [ ] **`POST /uploads` (§5.5) é a próxima tarefa** e não começa sem três
      respostas: onde o arquivo é gravado, o tamanho máximo e os tipos aceitos.
      A §5.5 já sugere 5 MB e png/jpeg/webp/pdf — falta confirmar, e falta o
      "onde".
- [ ] **Três pontos da agenda que a tarefa 6 levantou e não decidiu**
      (`docs/pendencias-tecnicas.md`, item 12, "Ficou devendo"): comunicado
      **arquivado** com evento futuro continua em `/agenda/proximos` e no
      `.ics`; `OPCIONAL` **marcado** cuja segmentação depois exclui o aluno fica
      preso na agenda dele; e `despublicar` apaga os registros de leitura junto
      com a agenda. Nenhum trava a 6b.
- [ ] **O `.ics` só serve para download.** A rota exige `Bearer`, e aplicativo
      de calendário não manda cabeçalho. Assinar a agenda no celular é escopo
      novo.
- [ ] **`LogAuditoria` da publicação (§6.2) e da dispensa (§6.4)**, e a
      notificação `DISPENSA_REGISTRADA`, estão em pé para a tarefa 9: nenhuma
      escrita do sistema registra log nem notifica ainda. Quando os módulos
      existirem, varrer as escritas já feitas — `ComunicadosService.publicar` e
      `AgendaService.dispensar` são as duas que a especificação nomeia.

O **pedido ao CPS** saiu da lista: o e-mail está descartado por tempo
indeterminado e o sistema não depende dele em nenhum fluxo. Se um dia houver
provedor, é implementar `EntregadorDeCredenciais` e trocar o `useClass` do
`EntregaModule` — nada mais.

### Dívida técnica vencida

Nenhuma. O e2e de `403 TROCA_DE_SENHA_OBRIGATORIA` foi pago em 01/10/2026
(`test/auth.e2e-spec.ts`).

### Ambiente: `npm` ou `pnpm`?

O commit `4e199f4` adicionou dois `pnpm-lock.yaml` (raiz e `apps/api`), mas o
repositório continua sendo **npm workspaces**, com `package-lock.json`, e não há
`pnpm-workspace.yaml`. Instalar com `pnpm install` em cada pasta gera dois
`node_modules` independentes, e aí `npx prisma db seed` falha da raiz: o Prisma
Client é gerado no `node_modules` de `apps/api` e o seed procura no da raiz
(`Module '"@prisma/client"' has no exported member 'PrismaClient'`). Saídas:

- instalar com `npm install` na raiz, como o README manda; ou
- manter o pnpm e rodar o seed por dentro de `apps/api`:
  `cd apps/api && TS_NODE_COMPILER_OPTIONS='{"module":"CommonJS"}' node --env-file=../../.env -r ts-node/register prisma/seed.ts`

Falta decidir qual dos dois gerenciadores fica, e apagar o lockfile do outro.

---

## 7. Armadilhas conhecidas

Coisas que já morderam. Leia antes de mexer nas áreas correspondentes.

1. **`OR: [{}]` no Prisma não casa com nada** — é o oposto de "todos". Segmento
   de escola inteira é `(null, null, null)` e produz cláusula vazia. Isso zerava
   o caso mais comum do sistema. **Use sempre `SegmentacaoService`** em vez de
   remontar o filtro à mão: `filtroDeMatriculas` para "que alunos este
   comunicado alcança" e `segmentosQueAlcancam` para o caminho inverso. A
   detecção de conflito (tarefa 7) vai precisar dos dois.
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
6. **Aluno pode não ter e-mail.** `Usuario.email` é nulável e a limpeza dos
   testes varre também `matricula` começando em `ZZ` — filtrar só por e-mail
   deixa contas de aluno para trás e quebra o teste seguinte por matrícula
   duplicada.
7. **`exceljs` traz `uuid@8.3.2`, que tem advisory moderado.** Não é alcançável
   aqui: a falha exige o argumento `buf` em `uuid` v3/v5/v6, e o exceljs só chama
   `v4()` sem argumentos, num caminho de escrita que nunca executamos. Tentativa
   de `overrides` no npm não pegou.

8. **`ESTA_NA_AGENDA` vai sempre dentro de um `AND`.** A regra da §5.8.1 é um
   `OR` (`automatico` ou `marcadoEm`), e `where` do Prisma só tem uma chave
   `OR`: espalhar a constante direto no objeto faz o próximo filtro com `OR`
   sobrescrevê-la em silêncio, e a agenda passa a mostrar registro de leitura.
   Use `AND: [ESTA_NA_AGENDA]`, como o `AgendaService` faz.
9. **Item automático o aluno só dispensa; item marcado o fan-out nunca toca.**
   `AgendaService.desmarcar` filtra `automatico: false` e
   `FanOutService.sincronizar` filtra `automatico: true`. Trocar os dois é o
   jeito mais fácil de quebrar o módulo.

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
- **Commits em Conventional Commits** (`feat:`, `fix:`, `test:`, `docs:`…), em
  português, com o porquê no corpo e sem co-autoria de assistente.
- **Datas sempre em UTC no banco**, convertidas para `America/Sao_Paulo` só na
  borda. Não use `new Date()` em regra de negócio testável — injete o
  `RelogioService`.

### Próximo passo

**Tarefa 6b: `uploads` (§5.5).** Duas rotas: `POST /uploads` (AD/GR/SA,
`multipart/form-data`) e `DELETE /uploads/:id` (autor / SA, remove upload órfão).

**Não comece sem perguntar ao dono do projeto:**

1. **Onde o arquivo é gravado?** Disco do servidor da escola, volume do Docker,
   ou armazenamento externo. Decide também como a `url` do `Anexo` é servida.
2. **Tamanho máximo.** A §5.5 diz 5 MB — confirmar.
3. **Tipos aceitos.** A §5.5 diz `image/png`, `image/jpeg`, `image/webp` e
   `application/pdf` — confirmar.
4. **Quem é o "autor" de um upload órfão?** A §5.5 diz que `DELETE /uploads/:id`
   é de "autor / SA", mas `Anexo` **não tem coluna de quem enviou**, e anexo
   órfão não tem comunicado de onde tirar o autor. Ou entra um `enviadoPorId`
   (mudança de schema, pedir antes), ou a regra muda.

O que já existe e deve ser reusado:

- O model `Anexo`, com `comunicadoId` nulável justamente para o upload existir
  antes de ser vinculado.
- `ComunicadosService.validarAnexos` e o `anexosIds` de `POST`/`PATCH
  /comunicados` — o vínculo já funciona e já tem e2e ("vincula anexo órfão").
- `ANEXO_INVALIDO` (422) na tabela 4.1.
- `@types/multer` já está nas `devDependencies`, e o `multer` vem com o
  `@nestjs/platform-express`: o `multipart` não pede dependência nova.

Depois vem a **tarefa 7 (conflitos)**, que fecha os passos 3, 4b e 4c da §6.2 —
o `POST /comunicados/:id/publicar` já aceita `confirmarConflitos`, mas hoje não
há o que confirmar. O seed já traz dois comunicados propositalmente sobrepostos
como fixture dessa tarefa. A agenda do aluno (tarefa 6) não precisa mudar para
ela.
