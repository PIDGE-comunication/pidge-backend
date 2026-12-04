# Pidge — Handoff

Estado do backend e o que falta. Escrito para quem chega agora, com ou sem
assistente de IA.

**Última atualização:** 2026-12-03 · backend e frontend completos · o frontend
sobe no compose de produção daqui · próximo passo: **implantar**, seguindo
`docs/implantacao.md`

> ⚠️ **Mudou em 05/10/2026 — se você já tinha o repositório clonado, leia.**
> O repositório agora é **só pnpm** (um `pnpm-lock.yaml` na raiz; o
> `package-lock.json` e o lockfile de `apps/api` foram removidos) e exige
> **Node >= 24.7**. O pacote `argon2` saiu: o hash de senha é feito pelo
> `node:crypto`, porque o Smart App Control do Windows 11 bloqueava o binário
> nativo. Nada muda no banco nem nas senhas existentes. Para atualizar: apague
> `node_modules` (raiz e `apps/api`) e rode `pnpm install`. O porquê e o que
> ficou a vigiar estão em `docs/pendencias-tecnicas.md`, item 12.

---

## 1. Antes de escrever qualquer linha

1. Leia **`docs/pidge-especificacao-api.md`** por completo. É a fonte da verdade
   do domínio e da API. Não improvise regra de negócio que não esteja lá.
2. Leia **`CLAUDE.md`** — convenções obrigatórias e as regras de ouro.
3. Leia **`docs/pendencias-tecnicas.md`** — decisões adiadas, armadilhas e o que
   está esperando decisão do dono do projeto.

> O frontend fica no repositório `pidge-frontend`. Este é só a API — mas o
> compose de produção daqui sobe os dois, e espera o clone do front ao lado.

> ⚠️ **Mais de uma pessoa trabalha neste repositório.** Antes de começar, dê
> `git pull` e crie uma branch por tarefa (`tarefa-6-agenda-do-aluno`). Ao
> terminar, atualize este arquivo e a lista da seção 3 — é por ele que a próxima
> pessoa descobre onde você parou.

---

## 2. Subir do zero

```bash
cp .env.example .env          # e preencha, principalmente JWT_SECRET
pnpm install                  # na raiz, é workspace pnpm; já roda o prisma generate
docker compose up -d          # Postgres 16 na 5432
pnpm exec prisma migrate dev  # aplica as migrations
pnpm exec prisma db seed      # popula (idempotente, pode rodar duas vezes)
pnpm dev                      # API em http://localhost:3333/api/v1
```

Tudo roda **da raiz**, não de `apps/api` — o `package.json` da raiz aponta o
schema e o seed, e os scripts dele delegam para a API. Precisa de **Node >= 24.7**
e **pnpm 10**; não rode `npm install`.

### Verificação

```bash
pnpm build                    # deve passar sem warning
pnpm test                     # 586 unitários
pnpm test:e2e                 # 438 e2e, exigem Postgres no ar
```

Os três passaram em 2026-12-01, nestes números exatos, com Node 24.23.0. Se você clonou e algum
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
| `ALUNO` (30) | `20260001` … `20260030` | `Aluno@2026` |

O aluno `20260001` nasce com `precisaTrocarSenha: true`, para exercitar o primeiro
acesso. Os outros entram direto.

O seed também cria 3 cursos (DS, ADM, ENF), o ano letivo 2026 como corrente e 6
comunicados publicados — dois deles **propositalmente sobrepostos**, para servir
de fixture da detecção de conflito. Não "conserte" os horários. Eles entram
direto no banco, sem `Conflito` registrado: a detecção os enxerga, mas
`GET /conflitos` vem vazio numa base recém-semeada.

---

## 3. Ordem de implementação (§11 da especificação)

- [x] **1. Schema Prisma + migrations + seed**
- [x] **2. `auth` completo** — login, refresh, guards, troca de senha obrigatória
- [x] **3. `usuarios` + `cursos` + importação em lote**
- [x] **3.5. Ano letivo, virada de ano e fila de credenciais** *(não está na §11; nasceu das decisões da §10)*
- [x] **4. `comunicados` CRUD + `segmentacao.service` + `POST /segmentos/previa`**
- [x] **5. Publicação + fan-out de agenda**
- [x] **6. `agenda` do aluno + dispensas**
- [x] **6b. `uploads`** *(§5.5; entrou na ordem em 17/08/2026)*
- [x] **7. `conflitos`** — detecção, dry-run, publicação forçada, reavaliação
- [x] **8. `autorizacoes` do grêmio**
- [x] **9. `notificacoes` + `auditoria` + `dashboard`**
- [x] **10. Relatórios de participantes e exportações** *(branch `tarefa-10-relatorios`)*

> A §11 termina dizendo: *"Cada etapa deve sair com testes e2e das rotas do
> módulo antes de seguir para a próxima."* Isso foi seguido até aqui — mantenha.

### Depois da §11: o que falta para o uso real

Levantado em 24/11/2026 e decidido com o dono do projeto, uma pergunta por vez.
São três blocos, cada um numa branch e num PR, nesta ordem:

- [x] **11. Regras pendentes** (`tarefa-11-regras-pendentes`) — o fan-out para
      de apagar histórico, reativação repõe a agenda, notificações novas
      (`EVENTO_CANCELADO`, `EVENTO_ALTERADO`, obrigatório para quem chega
      depois), arquivar cancela o evento futuro, `COMUNICADO_EDITADO` na
      auditoria, proteção da própria conta do SA, troca de matrícula, curso
      inativo, rotina de hora em hora (arquivamento, órfãos, retenção),
      painel do SA com os comunicados dele e `Notificacao.entidadeId`.
- [x] **12. Produção** (`tarefa-12-producao`) — limite de tentativas no login,
      helmet, `GET /saude`, `trust proxy`, validação do `.env`, Dockerfile,
      compose de produção com Caddy (HTTPS) e o backup conjunto de banco e
      uploads, para uma VPS Linux.
- [x] **13. Contrato** (`tarefa-13-contrato`) — OpenAPI gerado do código
      (`@nestjs/swagger`), datas sempre em UTC `Z`, erros de validação por
      campo e em português, `corpo` em Markdown com limite, e os docs do
      front (`pidge-frontend/docs`) refeitos a partir do código.
- [x] **14. Frontend em produção** (`frontend-em-producao`) — todas as telas
      da §8 prontas em `pidge-frontend`; o compose de produção constrói o
      frontend do clone vizinho (`FRONTEND_DIR`) e o Caddy serve `/api` para a
      API e o resto para o Next, no mesmo domínio. Ensaiado de ponta a ponta
      numa instalação zerada em 03/12/2026.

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

### `/saude` (§5.1.3)

- [x] `GET /saude`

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
- [x] `POST /comunicados/:id/publicar` — `409 CONFLITO_DE_AGENDA` até confirmar
- [x] `POST /comunicados/:id/despublicar`
- [x] `POST /comunicados/:id/arquivar`
- [x] `POST /comunicados/verificar-conflitos` — dry-run
- [x] `GET /comunicados/:id/conflitos`

### `/agenda` (§5.8) — completo, tudo restrito a `ALUNO`

- [x] `GET /agenda` — `de`/`ate` recortam pelo evento; `visao` é só validado
- [x] `GET /agenda/proximos`
- [x] `GET /agenda/exportar.ics`
- [x] `POST /comunicados/:id/agenda` — só `OPCIONAL` com evento
- [x] `DELETE /comunicados/:id/agenda`
- [x] `POST /comunicados/:id/dispensa` — sem notificação nem log ainda (tarefa 9)
- [x] `DELETE /comunicados/:id/dispensa`
- [x] `POST /comunicados/:id/leitura`

### `/uploads` (§5.5) — completo

- [x] `POST /uploads` — PNG, JPEG, WebP e PDF até 5 MB, conferidos pelo conteúdo
- [x] `DELETE /uploads/:id` — só órfão, por quem enviou ou pelo SA
- [x] `GET /uploads/:id/arquivo` *(fora da §5.5 — ver §5.5.1)*

### `/conflitos` (§5.7) — completo

- [x] `GET /conflitos` — AD/GR veem os seus; SA, todos
- [x] `GET /conflitos/contagem`
- [x] `GET /conflitos/:id`
- [x] `POST /conflitos/:id/autorizar-convivencia` — só SA, `observacao` obrigatória
- [x] `POST /conflitos/:id/ciente` — marca as notificações do conflito como lidas

### `/autorizacoes` (§5.6) — completo

- [x] `POST /comunicados/:id/autorizacao` — qualquer membro do grêmio
- [x] `DELETE /comunicados/:id/autorizacao` — só quem solicitou
- [x] `GET /autorizacoes` — fila do SA, `solicitadoEm asc`
- [x] `GET /autorizacoes/contagem`
- [x] `GET /autorizacoes/:id` — com preview e conflitos
- [x] `POST /autorizacoes/:id/aprovar` — não publica
- [x] `POST /autorizacoes/:id/recusar` — `parecer` obrigatório

### `/notificacoes` (§5.10) — completo, para qualquer papel

- [x] `GET /notificacoes` — `?apenasNaoLidas=`, paginado
- [x] `GET /notificacoes/contagem`
- [x] `PATCH /notificacoes/:id/lida`
- [x] `POST /notificacoes/marcar-todas-lidas`

### `/dashboard` e `/auditoria` (§5.11) — completo

- [x] `GET /dashboard` — um formato por papel (§5.11.1)
- [x] `GET /auditoria` — só SA

### Relatórios (§5.9) — completo

- [x] `GET /comunicados/:id/participantes` — autor / SA, status derivado do nível
- [x] `GET /comunicados/:id/participantes/exportar` — XLSX ou CSV, auditado
- [x] `GET /comunicados/:id/metricas` — qualquer gestor

Todas as rotas da especificação existem. Não há módulo vazio no `AppModule`.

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
- [x] **Fan-out de agenda em escrita, nunca on-read.** É o que a §2.4 manda. A
      sincronização é idempotente e só apaga item `automatico: true`: o que o
      aluno marcar por conta própria é dele. A única escrita em linha do aluno
      é promovê-la a automática quando o comunicado é obrigatório para ele. `despublicar` e `DELETE`
      limpam a agenda inteira; `arquivar` mantém, porque a §5.4 pede histórico.
- [x] **A agenda acompanha a transferência de turma.** `PATCH /usuarios/:id` que
      mude curso, série ou turno refaz os obrigatórios daquele ano letivo.
- [x] **Os 12 códigos de erro extras entraram na tabela 4.1.** Não existe mais
      `CODIGOS_ADICIONAIS` nem `erros-adicionais.ts`: é uma constante só e um
      arquivo só. Código novo entra na §4.1 **e** em `CODIGOS_DE_ERRO`, nessa
      ordem — o teste quebra se faltar a classe.
- [x] **`NIVEL_INCOMPATIVEL` (422) é o 13º código extra da tabela 4.1.**
      Decidido em 05/10/2026: responde a marcar na agenda o que não é `OPCIONAL`
      (ou é `OPCIONAL` sem evento, §2.1) e a dispensar o que não é
      `OBRIGATORIO`. Não se reusou `DISPENSA_NAO_PERMITIDA` para o front poder
      distinguir os casos pelo código.
- [x] **Em `GET /agenda`, o recorte é `de`/`ate`; `visao` não muda a resposta.**
      Decidido em 05/10/2026. `de`/`ate` casam com itens cujo **evento** cruza o
      intervalo; sem os dois, vem a agenda inteira. A resposta é uma lista
      simples ordenada pelo início do evento, **sem paginação**. Montar mês,
      semana ou lista é do front.
- [x] **Dispensar o que já está dispensado troca a justificativa** e mantém o
      `dispensadoEm` da primeira dispensa. Decidido em 05/10/2026.
- [x] **Anexo vai para o disco do servidor, atrás de `ArmazenamentoDeArquivos`.**
      Decidido em 05/10/2026, com as regras na **§5.5.1**: pasta em
      `UPLOADS_DIR`, nome em disco igual ao id do anexo, download só com
      login (`GET /uploads/:id/arquivo`), tipo conferido pelos primeiros
      bytes, "autor" do upload em `Anexo.enviadoPorId` (migration
      `20261005171341_anexo_enviado_por`) e teto de 10 anexos por comunicado.
      S3 foi descartado por ora: pediria SDK, credenciais e fornecedor que
      ninguém escolheu. Trocar depois é uma classe nova, não uma reescrita.
- [x] **Conflito: só sobreposição nova pede confirmação, e a convivência
      autorizada não cai com edição.** Decidido em 05/10/2026 e escrito na
      **§5.7.1**. Par com conflito `PENDENTE` ou `CONVIVENCIA_AUTORIZADA` não
      volta no `409`; par `RESOLVIDO` que volta a se sobrepor, sim, e reusa o
      mesmo registro. `observacao` é obrigatória em `autorizar-convivencia`.
      `CONFLITO_NAO_ENCONTRADO` (404) é o 14º código extra da tabela 4.1.
- [x] **Qualquer membro do grêmio solicita autorização; só quem solicitou
      cancela.** Decidido em 05/10/2026 e escrito na **§5.6.1**. A
      `observacao` da aprovação é guardada na coluna `parecer`, sem mudança
      de schema. `AUTORIZACAO_NAO_ENCONTRADA` (404) é o 15º código extra da
      tabela 4.1.
- [x] **Editar um `REJEITADO` o devolve para `RASCUNHO`.** É a seta da §6.1,
      e o único caminho para reenviar um comunicado recusado. Até a tarefa 8
      o código o mantinha `REJEITADO`.
- [x] **Log de auditoria é explícito e na transação, só nas escritas
      sensíveis.** Decidido em 05/10/2026, com o catálogo na **§5.11.1**. Não
      é interceptor genérico: cada service chama `AuditoriaService.registrar`
      com o `tx` da escrita. O IP chega por `AsyncLocalStorage`.
- [x] **Notificação nasce na transação do fato que a causou** (§5.10.1). A
      decisão de autorização avisa quem solicitou e o autor; a dispensa
      avisa a cada envio, inclusive na troca de justificativa.
- [x] **O formato do `GET /dashboard`** foi aprovado em 05/10/2026 e está na
      §5.11.1. `NOTIFICACAO_NAO_ENCONTRADA` (404) é o 16º código extra da
      tabela 4.1.
- [x] **Relatórios (tarefa 10), decididos em 24/11/2026 e escritos na
      §5.9.1:** o `status` do participante é derivado do nível (não o
      `ItemAgenda.status` cru); a lista é o público atual mais quem saiu dele
      deixando leitura, marcação ou dispensa (`noPublicoAtual: false`); as
      métricas contam só o público atual; só há relatório de `PUBLICADO` e
      `ARQUIVADO` (senão `409 RELATORIO_INDISPONIVEL`, o 17º código extra da
      tabela 4.1); a exportação leva a justificativa e cada download grava
      `PARTICIPANTES_EXPORTADOS` no log — a única leitura auditada.
- [x] **Regras pendentes (tarefa 11), decididas em 24/11/2026**, escritas nas
      §5.2.2, §5.8.3, §5.10.1, §5.11.1 e §6.5:
      o fan-out nunca apaga o que o aluno fez (item com leitura ou dispensa só
      sai da agenda) e nunca mexe em comunicado encerrado; reativar aluno
      repõe a agenda; `COMUNICADO_OBRIGATORIO` avisa quem ganha um
      obrigatório por qualquer caminho, se o evento não acabou; arquivar antes
      do evento é cancelá-lo (`EVENTO_CANCELADO`, `STATUS:CANCELLED` no
      `.ics`), e o aluno ainda abre o arquivado da agenda, só para ler;
      `EVENTO_ALTERADO` quando data, horário ou local mudam;
      `COMUNICADO_EDITADO` no log só para publicado; SA não desativa nem
      exclui a si mesmo; credenciais trocam matrícula e aceitam `email: null`
      para aluno; curso desativado não aceita matrícula nova; rotina de hora
      em hora (fim da exibição, limpeza, órfãos, retenção); painel do SA com
      os comunicados dele; `Notificacao.entidade`/`entidadeId`. Três códigos
      novos na tabela 4.1: `OPERACAO_NA_PROPRIA_CONTA`, `CURSO_INATIVO`,
      `CREDENCIAL_INCOMPATIVEL`. Duas colunas novas: `Anexo.criadoEm` e
      `Notificacao.entidade`/`entidadeId` (migration
      `20261124201753_tarefa_11_criado_em_e_entidade`).
- [x] **A rotina não usa `@nestjs/schedule`**, embora tenha sido aprovado:
      `setInterval` com os ganchos do Nest resolve de hora em hora sem
      dependência nova.
- [x] **Os seis pontos da §10 estão fechados** e a própria §10 registra cada
      decisão. Nenhum deles exige mudança de schema.
- [x] **`SegmentacaoService` ganhou módulo próprio** (`SegmentacaoModule`).
      `comunicados` precisa do fan-out para publicar e `agenda` precisa da
      segmentação para achar o público-alvo — sem separar, os dois módulos
      ficariam em ciclo. Na tarefa 6 o `ComunicadoPolicyService` foi para o
      mesmo módulo, pelo mesmo motivo: as rotas do aluno precisam de
      `garantirPodeVer`.
- [x] **Política de senha:** mínimo de 8 caracteres, sem outra exigência.
- [x] **`/auth/eu`, `/auth/logout` e `/auth/trocar-senha`** são liberadas para
      quem está com senha provisória. A leitura literal da tabela 4.1 prenderia o
      usuário sem conseguir nem sair da conta.

---

## 6. Em aberto — **precisa de decisão do dono do projeto**

Em 17/08/2026 os pontos da §10 foram todos decididos, os códigos de erro
entraram na tabela 4.1 e a transferência de turma passou a refazer a agenda. O
que resta, em ordem de urgência:

Em 24/11/2026 a tarefa 11 resolveu a troca de matrícula, a limpeza de
upload órfão, a notificação de quem chega depois, o log da edição, a
retenção e o fim da exibição automático. O que resta:

- [ ] **Para onde vai a cópia externa do backup**, e por quanto tempo. O script
      guarda 30 dias na VPS; tirar da máquina depende de um destino.

O **pedido ao CPS** saiu da lista: o e-mail está descartado por tempo
indeterminado e o sistema não depende dele em nenhum fluxo. Se um dia houver
provedor, é implementar `EntregadorDeCredenciais` e trocar o `useClass` do
`EntregaModule` — nada mais.

### Dívida técnica vencida, que não precisa de decisão

- [x] **e2e de `403 TROCA_DE_SENHA_OBRIGATORIA`.** Feito na tarefa 12.
- [ ] **Dois campos nulos que o OpenAPI diz não nulos:**
      `ConflitoDaResposta.resolvidoPor` e `LogDeAuditoria.ator` (e, desde
      antes, `SegmentoDaResposta.curso`). O plugin do Swagger não marca
      `nullable` em tipo objeto literal com `| null`. O front corrige nos
      próprios tipos (`src/lib/tipos.ts`); aqui, falta anotar com
      `@ApiProperty({ nullable: true, ... })` e gerar o `openapi.json` de novo.
- [ ] **Três specs não passam no `tsc --noEmit`** (autorizacoes, duas vezes, e
      uploads). O ts-jest não confere tipos (`isolatedModules`), então os testes
      passam assim mesmo.

---

## 7. Armadilhas conhecidas

Coisas que já morderam. Leia antes de mexer nas áreas correspondentes.

1. **`OR: [{}]` no Prisma não casa com nada** — é o oposto de "todos". Segmento
   de escola inteira é `(null, null, null)` e produz cláusula vazia. Isso zerava
   o caso mais comum do sistema. **Use sempre `SegmentacaoService`** em vez de
   remontar o filtro à mão: `filtroDeMatriculas` para "que alunos este
   comunicado alcança" e `segmentosQueAlcancam` para o caminho inverso. A
   detecção de conflito usa `publicosSeCruzam`, do mesmo service.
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
8. **Binário nativo sem assinatura não carrega no Windows 11 com Smart App
   Control.** Foi o que tirou o pacote `argon2` do projeto: o erro é
   `ERR_DLOPEN_FAILED`, "uma política de Controle de Aplicativo bloqueou este
   arquivo". Antes de propor dependência com `.node` (bcrypt, sharp, sqlite…),
   procure alternativa no próprio Node. Hash de senha passa **sempre** por
   `src/auth/hash-de-senha.ts` — inclusive em seed e teste.

---

## 8. Como trabalhar aqui

As regras completas estão no `CLAUDE.md`. As que mais aparecem na prática:

- **Não invente regra de negócio.** Se a especificação não cobre o caso, pare e
  pergunte. Não escolha "o mais razoável".
- **Não altere o schema Prisma sem avisar.**
- **Não instale dependência nova sem justificar** em uma linha.
- **Um módulo por vez**, na ordem da §11.
- **Teste antes de dizer que terminou.** Rode `pnpm test` e `pnpm build` e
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

### Próximo passo

**Implantar**, pelo `docs/implantacao.md`: clonar os dois repositórios lado a
lado, criar o primeiro Super Admin, agendar o backup e tirar a cópia da máquina
(ver a seção 6). O frontend está completo em `pidge-frontend`.

### O que a tarefa 13 deixou pronto

- **`pnpm openapi:gerar` depois de mudar rota, DTO ou resposta.** Falha se uma
  rota ficar sem formato. Resposta é `class` em `tipos.ts`, não `interface`, e
  o controller a importa sem `import type`; lista paginada usa
  `@RespondePaginado(X)` e download, `@RespondeArquivo(...)`.
- **Validador novo sem tradução quebra o teste** de `comum/validacao`.
- **O seed anda com o calendário**: os comunicados nascem em torno de hoje. Ele
  continua sem fan-out, então a agenda do aluno nasce vazia.

### O que a tarefa 12 deixou pronto

O passo a passo do servidor está em `docs/implantacao.md`.

- **O primeiro Super Admin nasce por `pnpm super-admin:criar`** (decidido em
  01/12/2026), que recusa se já houver um. Não rode o seed em produção.
- **Configuração da aplicação vai em `src/configurar-aplicacao.ts`**, usada por
  `main.ts` e pelos e2e. Não configure nada só no `main.ts`.
- **Todo e2e sobe por `subirAplicacao()`**: é ela que afrouxa o limite de login.
- **O `.env` é conferido no boot**, e não pelo `validate` do ConfigModule, que
  congelaria valores que os e2e mudam depois.
- **Backup e restauração foram ensaiados** em 01/12/2026 com a pilha completa:
  dados apagados, restaurados e conferidos, e pacote corrompido recusado. Só
  não foi testado em VPS real, com domínio e certificado públicos.

### O que a tarefa 11 deixou pronto

- **`FanOutService` é o único lugar que avisa `COMUNICADO_OBRIGATORIO`.** Quem
  chamar `sincronizar`, `replicarObrigatoriosVigentes` ou
  `ressincronizarAluno` não precisa (nem deve) notificar por fora.
- **O fan-out nunca apaga item com interação** (`retirar`, com o filtro
  `COM_INTERACAO`). Se for escrever outro caminho que tire alunos de um
  obrigatório, passe por ele.
- **Política do aluno em duas:** `garantirPodeVer` (abrir, anexo, leitura —
  inclui o arquivado da agenda) e `garantirPodeAgir` (marcar, dispensar).
  Para `garantirPodeVer` reconhecer o histórico, o objeto precisa trazer `id`.
- **Notificação nova:** espalhe `...ALVOS.x(id)` no conteúdo, nunca monte
  `linkRelativo` à mão — é o que garante `entidade`/`entidadeId` certos.
- **`ComunicadosService.avisarCancelamento`** roda antes de `fanOut.limpar`:
  depois não há mais de quem era a agenda.
- **A rotina mora em `src/manutencao/`.** Nos e2e ela fica desligada
  (`test/ambiente.ts`); para testar, `app.get(ManutencaoService).executar()`.
  Ela arquiva o que venceu no banco inteiro — inclusive os comunicados do
  seed, que são de setembro a novembro de 2026.
- **`ConflitoService.reavaliar`** aceita ator nulo e `{ notificar: false }`.

### O que a tarefa 10 deixou pronto

Tudo em `src/relatorios/`. O que vale saber antes de mexer ali:

- **As regras são funções puras**, em `engajamento.ts` (status derivado,
  filtro, ordenação, contagem) e `planilha-de-participantes.ts` (CSV, XLSX,
  injeção de fórmula). O service só carrega do banco e monta o universo.
- **O universo é montado inteiro em memória** e filtrado, ordenado e
  paginado ali. É o que garante que lista, planilha e métricas contem a mesma
  coisa. Na escala de uma escola (centenas a poucos milhares de alunos por
  comunicado) é barato; se um dia não for, a paginação desce para o banco.
- **O status nunca é o `ItemAgenda.status` cru.** Leitura pura de `OPCIONAL`
  nasce `CONFIRMADO` no banco; no relatório é `NAO_MARCADO`. Há teste para
  isso nos dois níveis (unitário e e2e).
- **Quem saiu do público e não fez nada sai da lista.** Só fica quem tem
  leitura, marcação ou dispensa (`temInteracao`).
- **O código de turma** (`DS1M`) vem de `turma.ts`, que pode ser reusado onde
  mais o front precisar dele.
- **`FUSO_DA_ESCOLA` passou a ser exportado** por `relogio.service.ts`, para a
  planilha formatar datas no fuso da escola.

### O que a tarefa 9 deixou pronto

Três módulos: `src/notificacoes/`, `src/auditoria/` e `src/dashboard/`. Os dois
primeiros são `@Global`. O que vale saber antes de mexer:

- **Notificar e auditar são chamadas explícitas, com o `tx` da escrita.**
  `notificacoes.notificar(destinatarios, conteudo, tx)` e
  `auditoria.registrar(evento, tx)`. Não passe sem o `tx`: fora da transação,
  uma escrita desfeita deixaria notificação e log de algo que não aconteceu.
- **Ação de auditoria nova** entra primeiro em `src/auditoria/acoes.ts` — o
  filtro de `GET /auditoria` valida contra essa lista — e na tabela da §5.11.1.
- **Nunca ponha senha, hash, token ou justificativa em payload de log.** Há
  teste que varre os logs procurando por isso.
- **O IP do log vem de `AsyncLocalStorage`**, aberto por um middleware em toda
  rota (`ContextoDaRequisicaoMiddleware`, registrado no `AppModule`).
- **Os links das notificações estão em um lugar só**: `LINKS`, em
  `src/notificacoes/tipos.ts`. O do conflito é também a chave que o
  `POST /conflitos/:id/ciente` usa — não mude o formato sem ler o item 17.
- **O dashboard não tem regra própria**: cada número vem do service dono do
  assunto, com o escopo dele. Para acrescentar um contador, exponha-o no
  service certo e some aqui.
- **Comunicado de teste tem de começar com "E2E "**: é por esse prefixo que a
  limpeza dos e2e acha as notificações mandadas a contas do seed.

### O que a tarefa 8 deixou pronto

Tudo em `src/autorizacoes/`. O que vale saber antes de mexer ali:

- **Aprovar não publica.** O comunicado vai a `AUTORIZADO` e o autor ainda
  precisa chamar `/publicar` — onde a detecção de conflito roda normalmente.
- **Cada pedido cria uma `SolicitacaoAutorizacao` nova**; as antigas são
  histórico e nunca são reabertas. Por isso `comunicadoId` não é único.
- **Toda mudança de status passa pelo `ComunicadoStateService`** e escreve em
  comunicado e solicitação na mesma transação.
- **O solicitante pode não ser o autor.** Qualquer membro do grêmio solicita;
  só quem solicitou cancela; só o autor publica.
- **`parecer` guarda os dois textos do Super Admin**: o da recusa e a
  `observacao` da aprovação.

### O que a tarefa 7 deixou pronto

Tudo em `src/conflitos/`. `ConflitoService` faz detecção, registro e
reavaliação; `ComunicadosService` o chama em publicar, editar, despublicar,
arquivar e excluir. O que vale saber antes de mexer ali:

- **Conflito = horário de evento sobreposto + público em comum** (§2.1). Só
  `PUBLICADO` e não excluído ocupa horário. Janela de exibição não entra.
- **`exigirConfirmacao` roda antes da transação e lança o `409`**; `registrar`
  e `reavaliar` rodam dentro dela. Em edição, a ordem é registrar e depois
  reavaliar.
- **Só sobreposição nova pede confirmação** — par com conflito em aberto é
  pulado. Não "simplifique" isso: sem o filtro, corrigir um título exigiria
  reconfirmar todos os conflitos.
- **Não existe rota para resolver conflito.** Quem resolve é `reavaliar`,
  chamado depois de qualquer mudança no comunicado. Operação nova que mexa em
  status, horário ou segmento de comunicado **precisa chamá-lo**.
- **`CONVIVENCIA_AUTORIZADA` nunca é rebaixada** por `reavaliar`.
- Os testes que publicam dois eventos no mesmo horário sem querer testar
  conflito (`test/agenda.e2e-spec.ts`) confirmam o `409` no helper.

### O que a tarefa 6b deixou pronto

As rotas da §5.5 estão em `src/uploads/`. O que vale saber antes de mexer ali:

- **O arquivo vai para o disco, o registro para o banco.** `UPLOADS_DIR` no
  `.env` diz a pasta (padrão: `uploads/` na raiz, fora do git). Tudo passa pela
  interface `ArmazenamentoDeArquivos`; o nome em disco é o id do anexo.
- **Ordem das escritas:** envio grava arquivo → linha; remoção apaga linha →
  arquivo. Não inverta: é o que garante que nunca exista anexo sem arquivo.
- **`pnpm uploads:conferir`** compara banco e pasta. Rode depois de restaurar
  backup.
- **O download é autenticado** (`GET /uploads/:id/arquivo`). O front não pode
  usar a `url` direto em `<img src>`; precisa buscar com o token.
- **Em produção, a pasta precisa de backup junto com o banco.** O checklist
  completo está em `docs/pendencias-tecnicas.md`, item 14 — **não foi feito
  ainda** e é a primeira coisa a ler quando houver servidor.
- Os e2e gravam em pasta temporária (`UPLOADS_DIR` é trocado no topo de
  `test/uploads.e2e-spec.ts`), nunca na sua pasta de uploads.

### O que a tarefa 6 deixou pronto

As oito rotas da §5.8 estão em `src/agenda/`: `AgendaController` (`/agenda`),
`AgendaDoComunicadoController` (`/comunicados/:id/agenda|dispensa|leitura`) e
`AgendaService`. O que vale saber antes de mexer ali:

| `automatico` | `marcadoEm` | O que é | Na agenda? |
|:--:|:--:|---|:--:|
| `true` | — | veio do fan-out de um `OBRIGATORIO` | **sim** |
| `false` | preenchido | o aluno marcou um `OPCIONAL` | **sim** |
| `false` | `null` | só registro de leitura | **não** |

- **Nenhuma rota do aluno apaga `ItemAgenda`.** Desmarcar zera `marcadoEm`,
  cancelar dispensa volta o status — a linha fica, porque é nela que `lidoEm`
  mora. Quem apaga é só o `FanOutService`.
- **Toda ação sobre um comunicado passa por `garantirPodeVer`**: o aluno só
  marca, dispensa ou lê o que consegue abrir.
- **O fan-out agora "assume" a linha que o aluno já tinha.** Se um `OPCIONAL`
  lido ou marcado vira `OBRIGATORIO`, a linha passa a `automatico: true` em vez
  de ser pulada pelo `skipDuplicates`. Sem isso o aluno ficaria com um
  obrigatório fora da agenda.
- **Devendo para a tarefa 9:** a notificação `DISPENSA_REGISTRADA` e o
  `LogAuditoria` da dispensa (§6.4). Ver `docs/pendencias-tecnicas.md`, item 13.
- **Para a tarefa 9 (dashboard):** o contador de não lidos conta `ItemAgenda`
  com `lidoEm IS NULL` — e comunicado que o aluno nunca abriu **não tem linha**,
  a não ser que seja obrigatório. O contador vai precisar partir dos comunicados
  que alcançam o aluno, não só dos itens.
