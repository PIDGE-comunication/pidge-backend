# Pidge — Especificação de Domínio e API

> Documento de referência para agentes de IA (Claude Code / Codex) implementarem o backend e integrarem o frontend.
> **Stack:** NestJS + Prisma + PostgreSQL (API) · Next.js App Router + TypeScript (web).

---

## 1. Contexto

Pidge (Plataforma Integrada de Divulgação e Gestão Escolar) é um sistema de comunicados para uma escola de ensino médio com técnico integrado. Comunicados são publicados por gestores e direcionados a segmentos da escola; alunos os visualizam e os registram em uma agenda pessoal.

**Não existe cadastro público.** Todas as contas — inclusive as de aluno — são criadas pelo Super Admin. O aluno apenas recebe credenciais e faz login.

**O aluno entra pela matrícula, não por e-mail** (decidido em 17/08/2026). A escola é uma ETEC e não tem caixa postal para dar ao aluno; o e-mail do Centro Paula Souza também não é utilizável para envio. A matrícula é única na escola, acompanha a pessoa para sempre e mora em `Usuario`. O e-mail continua sendo o login da gestão e é opcional para o aluno.

**A matrícula (RM) tem exatamente 8 dígitos, só números** — por exemplo, `20240018` (decidido em 04/12/2026). A API recusa qualquer outro formato no cadastro (`POST /usuarios`), na troca de credenciais (`PATCH /usuarios/:id/credenciais`) e em cada linha da importação. O login não confere o formato: uma matrícula fora dele só não encontra conta.

### 1.1 Papéis

| Papel | Descrição |
|---|---|
| `SUPER_ADMIN` | Gestão de contas (criar, editar login, desativar, excluir), gestão de cursos, autorização de publicações do grêmio, auditoria. |
| `ADMIN` | Cria e publica comunicados diretamente, sem autorização prévia. Vê todos os comunicados e as confirmações dos seus. |
| `GREMIO` | Cria comunicados, mas precisa de autorização do Super Admin para publicar. Mesmos poderes de leitura do Admin. |
| `ALUNO` | Lê comunicados direcionados ao seu segmento, marca/desmarca itens na agenda, justifica dispensas de comunicados obrigatórios. |

---

## 2. Decisões de modelagem

Estas decisões são premissas do projeto. O agente deve segui-las e **não** improvisar alternativas.

### 2.1 Duas janelas de tempo distintas

Um comunicado tem **duas** faixas temporais que não devem ser confundidas:

- **Janela de exibição** (`inicioExibicao`, `fimExibicao`) — período em que o comunicado aparece no mural do aluno. Ex.: publicado dia 01, some do mural dia 20.
- **Janela do evento** (`inicioEvento`, `fimEvento`) — o que efetivamente ocupa a agenda do aluno. Ex.: "Simulado ENEM, 14/09 das 13h às 17h".

**A detecção de conflito usa exclusivamente a janela do evento.** Dois comunicados podem ficar visíveis ao mesmo tempo sem conflito nenhum; conflito é quando duas coisas acontecem ao mesmo tempo para o mesmo público.

Comunicados puramente informativos (sem evento) têm `inicioEvento = null` e **nunca** entram em detecção de conflito nem na agenda.

### 2.2 Segmentação por interseção de filtros nulos

Um comunicado tem 1..N `SegmentoAlvo`. Cada segmento é uma tripla `(cursoId?, serie?, turno?)` onde **`null` significa "todos"**.

- Escola inteira → um segmento `(null, null, null)`
- Todo o 3º ano da tarde → `(null, TERCEIRO, TARDE)`
- Só DS 2º ano manhã → `(dsId, SEGUNDO, MANHA)`
- DS e ADM do 1º ano → dois segmentos: `(dsId, PRIMEIRO, null)` e `(admId, PRIMEIRO, null)`

Um aluno recebe o comunicado se casar com **pelo menos um** segmento. Dois segmentos se intersectam se, para cada uma das três dimensões, um dos lados é `null` **ou** os valores são iguais.

### 2.3 Níveis de obrigatoriedade

| Nível | Vai pra agenda? | Aluno pode remover? |
|---|---|---|
| `INFORMATIVO` | Não | — (só marca leitura) |
| `OPCIONAL` | Só se o aluno marcar | Sim, livremente |
| `OBRIGATORIO` | **Sim, automaticamente na publicação** | Só via dispensa com justificativa (texto obrigatório, mín. 10 caracteres) |

A dispensa **não remove** o item da agenda: muda seu status para `DISPENSADO`, mantém o registro visível ao aluno em estado neutro e o expõe ao autor no relatório. Dispensa é reversível pelo aluno (`DELETE /comunicados/:id/dispensa`).

### 2.4 Fan-out de agenda

Na publicação de um comunicado `OBRIGATORIO`, o job de fan-out cria um `ItemAgenda` com status `CONFIRMADO` para cada aluno do público-alvo, dentro de uma transação. Para alunos criados **depois** da publicação, um hook no cadastro replica os obrigatórios ainda vigentes.

> Escala esperada (centenas a poucos milhares de alunos) torna fan-out em escrita aceitável e simplifica muito as consultas de agenda. Não implementar fan-out on-read.

---

## 3. Schema Prisma

> **Esta seção é uma cópia de `apps/api/prisma/schema.prisma`**, que é o
> artefato vigente. Ao alterar o schema, sincronize as duas — e avise o dono do
> projeto antes, como manda o `CLAUDE.md`.

Divergências em relação à primeira redação desta seção, todas aprovadas antes de
virarem migration:

| # | Mudança | Por quê | Quando |
|---|---|---|---|
| 0 | `Usuario.matricula` (única) e `Usuario.email` nulável | O aluno entra pela matrícula; a escola não tem caixa postal para dar a ele e o e-mail do Centro Paula Souza não é utilizável (§10, item 3). A matrícula fica em `Usuario`, não em `PerfilAluno`, porque identifica a pessoa e não o ano. | 17/08/2026 |
| 1 | `PerfilAluno` com uma linha por aluno **por ano letivo** (`@@unique([usuarioId, anoLetivo])`) | Histórico de matrícula é o que faz repetência funcionar (§10, item 2). | 17/08/2026 |
| 2 | `Comunicado.anoLetivo` | Decorrência do item anterior: o público-alvo é resolvido dentro de um ano. | 17/08/2026 |
| 3 | `Anexo.comunicadoId` nulável | A §5.5 cria o upload antes de vinculá-lo, e `DELETE /uploads/:id` remove anexo órfão. | 16/08/2026 |
| 4 | `SolicitacaoAutorizacao` **sem** `@unique` em `comunicadoId` | Preserva o histórico de solicitações canceladas e recusadas que a §5.6 descreve. | 16/08/2026 |
| 5 | `solicitante`, `revisor` e `resolvidoPor` viraram relações reais com `Usuario` | Eram ids soltos, sem integridade referencial. | 16/08/2026 |
| 6 | Models `Sessao` e `RedefinicaoDeSenha` | Sem elas `/auth/logout` não revoga nada e `/auth/senha/redefinir` não tem onde validar o token (§4 e §5.1). | 16/08/2026 |
| 7 | Model `AnoLetivo` | O ano corrente é dado virado pela secretaria no painel, não variável de ambiente (§10, item 2). | 17/08/2026 |
| 8 | Model `EntregaPendente` + enum `TipoDeCredencial` | A fila do Super Admin que substitui o e-mail transacional (§10, item 3). Guarda de quem é a pendência, nunca a senha. | 17/08/2026 |
| 9 | Colunas em `snake_case` via `@map` | Convenção do `CLAUDE.md` e do SQL da §6.2. | 16/08/2026 |
| 10 | `ItemAgenda.marcadoEm` | `POST /comunicados/:id/leitura` grava `lidoEm`, que mora em `ItemAgenda` — então ler um `INFORMATIVO` ou um `OPCIONAL` não marcado precisa criar o item. Sem esta coluna, esse item seria indistinguível do que o aluno marcou de propósito e apareceria na agenda, contra a §2.3. Ver §5.8.1. | 21/09/2026 |
| 11 | `Anexo.enviadoPorId` (relação com `Usuario`, `onDelete: SetNull`) | `DELETE /uploads/:id` é de "autor / SA" (§5.5), e um anexo órfão ainda não tem comunicado de onde tirar o autor. Sem a coluna, não há como saber quem enviou. | 05/10/2026 |
| 12 | `Anexo.criadoEm` | A rotina de manutenção (§6.5) apaga o anexo órfão com mais de 24h, e sem a data não há "mais de 24h". As linhas que já existiam ganharam a data da migration. | 24/11/2026 |
| 13 | `Notificacao.entidade` e `Notificacao.entidadeId`, com índice `(usuarioId, entidade, entidadeId)` | A notificação não sabia de que falava: `POST /conflitos/:id/ciente` a achava comparando o texto do link. Agora `ciente` e `POST /comunicados/:id/leitura` marcam como lidas pela coluna. A migration preencheu as antigas a partir do link. | 24/11/2026 |

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum Papel {
  SUPER_ADMIN
  ADMIN
  GREMIO
  ALUNO

  @@map("papel")
}

enum Turno {
  MANHA
  TARDE
  NOITE
  INTEGRAL

  @@map("turno")
}

enum Serie {
  PRIMEIRO
  SEGUNDO
  TERCEIRO

  @@map("serie")
}

enum NivelObrig {
  INFORMATIVO
  OPCIONAL
  OBRIGATORIO

  @@map("nivel_obrig")
}

enum StatusComunicado {
  RASCUNHO
  AGUARDANDO_AUTORIZACAO
  AUTORIZADO
  REJEITADO
  PUBLICADO
  ARQUIVADO

  @@map("status_comunicado")
}

enum StatusItemAgenda {
  CONFIRMADO
  DISPENSADO

  @@map("status_item_agenda")
}

enum StatusConflito {
  PENDENTE
  RESOLVIDO
  CONVIVENCIA_AUTORIZADA

  @@map("status_conflito")
}

enum StatusSolicitacao {
  PENDENTE
  APROVADA
  RECUSADA
  CANCELADA

  @@map("status_solicitacao")
}

enum TipoDeCredencial {
  SENHA_PROVISORIA
  REDEFINICAO_DE_SENHA

  @@map("tipo_de_credencial")
}

/// Ano letivo da escola. Existe porque a virada de ano é feita pela secretaria,
/// não por quem tem acesso ao servidor — então o ano corrente é dado, e não
/// configuração de ambiente. Exatamente um registro fica `corrente`; quem
/// garante isso é o AnosLetivosService, em transação.
model AnoLetivo {
  ano          Int      @id
  inicioEm     DateTime @map("inicio_em")
  fimEm        DateTime @map("fim_em")
  corrente     Boolean  @default(false)
  criadoEm     DateTime @default(now()) @map("criado_em")
  atualizadoEm DateTime @updatedAt @map("atualizado_em")

  @@index([corrente])
  @@map("ano_letivo")
}

/// Credencial que precisa chegar a alguém pelas mãos do Super Admin.
///
/// Guarda apenas de quem é a pendência, nunca a senha: o SA resolve gerando uma
/// nova em `POST /usuarios/:id/resetar-senha` e lendo o valor na tela. Existe
/// porque a escola é uma ETEC e não pode enviar e-mail pelo domínio do Centro
/// Paula Souza — ver docs/pendencias-tecnicas.md, item 2.
model EntregaPendente {
  id            String           @id @default(uuid())
  usuarioId     String           @map("usuario_id")
  usuario       Usuario          @relation("credencialDe", fields: [usuarioId], references: [id], onDelete: Cascade)
  tipo          TipoDeCredencial
  criadoEm      DateTime         @default(now()) @map("criado_em")
  entregueEm    DateTime?        @map("entregue_em")
  entreguePorId String?          @map("entregue_por_id")
  entreguePor   Usuario?         @relation("entregouCredencial", fields: [entreguePorId], references: [id])

  @@index([entregueEm, criadoEm])
  @@index([usuarioId])
  @@map("entrega_pendente")
}

model Usuario {
  id   String @id @default(uuid())
  nome String

  /// Login da gestão. Nulo é permitido porque a escola não tem caixa postal
  /// para aluno: quem entra por matrícula não precisa de e-mail. O Postgres
  /// aceita vários NULL sob um índice único.
  email String? @unique

  /// Login do aluno, e identidade dele para sempre — nunca reaproveitada por
  /// outra pessoa. Fica aqui, e não em PerfilAluno, porque identifica a pessoa
  /// e não a enturmação do ano: o mesmo número acompanha o aluno em 2026 e em
  /// 2027, e um índice único em PerfilAluno impediria a rematrícula.
  matricula String? @unique

  senhaHash          String    @map("senha_hash")
  papel              Papel
  ativo              Boolean   @default(true)
  precisaTrocarSenha Boolean   @default(true) @map("precisa_trocar_senha")
  ultimoLoginEm      DateTime? @map("ultimo_login_em")
  criadoEm           DateTime  @default(now()) @map("criado_em")
  atualizadoEm       DateTime  @updatedAt @map("atualizado_em")
  deletadoEm         DateTime? @map("deletado_em") // soft delete

  // Uma matrícula por ano letivo: ver PerfilAluno.
  perfisAluno PerfilAluno[]

  comunicados  Comunicado[]   @relation("autor")
  anexos       Anexo[]        @relation("anexoEnviado")
  itensAgenda  ItemAgenda[]
  notificacoes Notificacao[]
  logs         LogAuditoria[] @relation("ator")

  solicitacoesFeitas    SolicitacaoAutorizacao[] @relation("solicitante")
  solicitacoesRevisadas SolicitacaoAutorizacao[] @relation("revisor")
  conflitosResolvidos   Conflito[]

  sessoes             Sessao[]
  redefinicoesDeSenha RedefinicaoDeSenha[]

  credenciaisPendentes EntregaPendente[] @relation("credencialDe")
  credenciaisEntregues EntregaPendente[] @relation("entregouCredencial")

  @@index([papel, ativo])
  @@map("usuario")
}

/// Matrícula do aluno em um ano letivo. Uma linha por aluno por ano: na virada,
/// o aluno ganha uma linha nova em vez de ter a série sobrescrita. É isso que
/// mantém correto o público-alvo de comunicados antigos e faz o formando parar
/// de casar com segmentos sozinho, sem precisar de desativação manual.
model PerfilAluno {
  id        String  @id @default(uuid())
  usuarioId String  @map("usuario_id")
  usuario   Usuario @relation(fields: [usuarioId], references: [id], onDelete: Cascade)
  anoLetivo Int     @map("ano_letivo")
  cursoId   String  @map("curso_id")
  curso     Curso   @relation(fields: [cursoId], references: [id])
  serie     Serie
  turno     Turno

  @@unique([usuarioId, anoLetivo])
  @@index([anoLetivo, cursoId, serie, turno])
  @@map("perfil_aluno")
}

model Curso {
  id        String         @id @default(uuid())
  nome      String         @unique
  sigla     String         @unique
  ativo     Boolean        @default(true)
  alunos    PerfilAluno[]
  segmentos SegmentoAlvo[]

  @@map("curso")
}

model Comunicado {
  id        String           @id @default(uuid())
  titulo    String
  corpo     String // markdown / rich text serializado
  autorId   String           @map("autor_id")
  autor     Usuario          @relation("autor", fields: [autorId], references: [id])
  nivel     NivelObrig
  status    StatusComunicado @default(RASCUNHO)
  anoLetivo Int              @map("ano_letivo")

  inicioExibicao DateTime  @map("inicio_exibicao")
  fimExibicao    DateTime  @map("fim_exibicao")
  inicioEvento   DateTime? @map("inicio_evento") // null = comunicado sem evento
  fimEvento      DateTime? @map("fim_evento")
  local          String?

  publicadoEm  DateTime? @map("publicado_em")
  criadoEm     DateTime  @default(now()) @map("criado_em")
  atualizadoEm DateTime  @updatedAt @map("atualizado_em")
  deletadoEm   DateTime? @map("deletado_em")

  segmentos    SegmentoAlvo[]
  anexos       Anexo[]
  itensAgenda  ItemAgenda[]
  solicitacoes SolicitacaoAutorizacao[]
  conflitosA   Conflito[]               @relation("comunicadoA")
  conflitosB   Conflito[]               @relation("comunicadoB")

  @@index([status, inicioExibicao, fimExibicao])
  @@index([inicioEvento, fimEvento])
  @@index([anoLetivo, status])
  @@map("comunicado")
}

model SegmentoAlvo {
  id           String     @id @default(uuid())
  comunicadoId String     @map("comunicado_id")
  comunicado   Comunicado @relation(fields: [comunicadoId], references: [id], onDelete: Cascade)
  cursoId      String?    @map("curso_id") // null = todos os cursos
  curso        Curso?     @relation(fields: [cursoId], references: [id])
  serie        Serie? // null = todas as séries
  turno        Turno? // null = todos os turnos

  @@index([cursoId, serie, turno])
  @@map("segmento_alvo")
}

model Anexo {
  id           String      @id @default(uuid())
  // Nulável: o upload existe antes de ser vinculado a um comunicado (§5.5),
  // e DELETE /uploads/:id precisa poder remover anexo órfão.
  comunicadoId String?     @map("comunicado_id")
  comunicado   Comunicado? @relation(fields: [comunicadoId], references: [id], onDelete: Cascade)
  url          String
  nomeArquivo  String      @map("nome_arquivo")
  mimeType     String      @map("mime_type")
  tamanhoBytes Int         @map("tamanho_bytes")
  ordem        Int         @default(0)

  /// Quem fez o upload. É o "autor" que a §5.5 autoriza a remover o anexo
  /// órfão. Nulável para os anexos anteriores à coluna e para sobreviver à
  /// exclusão da conta.
  enviadoPorId String?     @map("enviado_por_id")
  enviadoPor   Usuario?    @relation("anexoEnviado", fields: [enviadoPorId], references: [id], onDelete: SetNull)

  /// Quando o arquivo foi enviado. Existe para a rotina de manutenção apagar o
  /// anexo órfão (nunca vinculado, ou tirado do comunicado) depois de 24h.
  criadoEm     DateTime    @default(now()) @map("criado_em")

  @@index([comunicadoId])
  @@map("anexo")
}

model ItemAgenda {
  id            String           @id @default(uuid())
  alunoId       String           @map("aluno_id")
  aluno         Usuario          @relation(fields: [alunoId], references: [id], onDelete: Cascade)
  comunicadoId  String           @map("comunicado_id")
  comunicado    Comunicado       @relation(fields: [comunicadoId], references: [id], onDelete: Cascade)
  status        StatusItemAgenda @default(CONFIRMADO)
  automatico    Boolean          @default(false) // true = veio de comunicado OBRIGATORIO
  justificativa String? // obrigatório quando status = DISPENSADO

  /// Quando o aluno marcou o comunicado na agenda por vontade própria (§5.8,
  /// `POST /comunicados/:id/agenda`). Existe porque `POST /leitura` também
  /// cria `ItemAgenda` — é onde `lidoEm` mora — e sem esta coluna um aluno que
  /// apenas abriu um `OPCIONAL` ficaria com ele na agenda, contra a §2.3.
  ///
  /// A regra que decorre daqui: **o item está na agenda se, e somente se,
  /// `automatico = true` ou `marcadoEm != null`**. Item com os dois vazios é
  /// registro de leitura, e nada mais.
  marcadoEm     DateTime?        @map("marcado_em")

  dispensadoEm  DateTime?        @map("dispensado_em")
  lidoEm        DateTime?        @map("lido_em")
  criadoEm      DateTime         @default(now()) @map("criado_em")

  @@unique([alunoId, comunicadoId])
  @@index([alunoId, status])
  @@map("item_agenda")
}

model SolicitacaoAutorizacao {
  id            String            @id @default(uuid())
  comunicadoId  String            @map("comunicado_id")
  comunicado    Comunicado        @relation(fields: [comunicadoId], references: [id], onDelete: Cascade)
  solicitanteId String            @map("solicitante_id")
  solicitante   Usuario           @relation("solicitante", fields: [solicitanteId], references: [id])
  status        StatusSolicitacao @default(PENDENTE)
  revisorId     String?           @map("revisor_id")
  revisor       Usuario?          @relation("revisor", fields: [revisorId], references: [id])
  parecer       String? // obrigatório quando RECUSADA
  solicitadoEm  DateTime          @default(now()) @map("solicitado_em")
  revisadoEm    DateTime?         @map("revisado_em")

  @@index([status, solicitadoEm])
  @@index([comunicadoId, solicitadoEm])
  @@map("solicitacao_autorizacao")
}

model Conflito {
  id             String         @id @default(uuid())
  comunicadoAId  String         @map("comunicado_a_id") // o mais antigo (publicado primeiro)
  comunicadoA    Comunicado     @relation("comunicadoA", fields: [comunicadoAId], references: [id], onDelete: Cascade)
  comunicadoBId  String         @map("comunicado_b_id") // o que foi publicado por cima
  comunicadoB    Comunicado     @relation("comunicadoB", fields: [comunicadoBId], references: [id], onDelete: Cascade)
  status         StatusConflito @default(PENDENTE)
  alunosAfetados Int            @map("alunos_afetados")
  detectadoEm    DateTime       @default(now()) @map("detectado_em")
  resolvidoEm    DateTime?      @map("resolvido_em")
  resolvidoPorId String?        @map("resolvido_por")
  resolvidoPor   Usuario?       @relation(fields: [resolvidoPorId], references: [id])
  observacao     String?

  @@unique([comunicadoAId, comunicadoBId])
  @@index([status])
  @@map("conflito")
}

model Notificacao {
  id           String    @id @default(uuid())
  usuarioId    String    @map("usuario_id")
  usuario      Usuario   @relation(fields: [usuarioId], references: [id], onDelete: Cascade)
  tipo         String // CONFLITO_DETECTADO | AUTORIZACAO_SOLICITADA | ...
  titulo       String
  mensagem     String
  linkRelativo String?   @map("link_relativo")

  /// De que a notificação fala: `Comunicado`, `Conflito` ou
  /// `SolicitacaoAutorizacao`, e o id. É por aqui — e não pelo texto do link —
  /// que `POST /conflitos/:id/ciente` e `POST /comunicados/:id/leitura` acham
  /// as notificações a marcar como lidas.
  entidade     String?
  entidadeId   String?   @map("entidade_id")

  lidaEm       DateTime? @map("lida_em")
  criadoEm     DateTime  @default(now()) @map("criado_em")

  @@index([usuarioId, lidaEm])
  @@index([usuarioId, entidade, entidadeId])
  @@map("notificacao")
}

model LogAuditoria {
  id            String   @id @default(uuid())
  atorId        String?  @map("ator_id")
  ator          Usuario? @relation("ator", fields: [atorId], references: [id])
  acao          String // USUARIO_EXCLUIDO | COMUNICADO_PUBLICADO | ...
  entidade      String
  entidadeId    String   @map("entidade_id")
  payloadAntes  Json?    @map("payload_antes")
  payloadDepois Json?    @map("payload_depois")
  ip            String?
  criadoEm      DateTime @default(now()) @map("criado_em")

  @@index([entidade, entidadeId])
  @@index([criadoEm])
  @@map("log_auditoria")
}

/// Refresh token ativo. A especificação chama isso de "sessão" na §5.2
/// ("invalida sessões ativas"). Guarda o hash, nunca o token em claro.
model Sessao {
  id         String    @id @default(uuid())
  usuarioId  String    @map("usuario_id")
  usuario    Usuario   @relation(fields: [usuarioId], references: [id], onDelete: Cascade)
  tokenHash  String    @unique @map("token_hash")
  expiraEm   DateTime  @map("expira_em")
  revogadaEm DateTime? @map("revogada_em")
  ip         String?
  userAgent  String?   @map("user_agent")
  criadoEm   DateTime  @default(now()) @map("criado_em")

  @@index([usuarioId, revogadaEm])
  @@index([expiraEm])
  @@map("sessao")
}

/// Token de POST /auth/senha/redefinir. Também guarda apenas o hash.
model RedefinicaoDeSenha {
  id        String    @id @default(uuid())
  usuarioId String    @map("usuario_id")
  usuario   Usuario   @relation(fields: [usuarioId], references: [id], onDelete: Cascade)
  tokenHash String    @unique @map("token_hash")
  expiraEm  DateTime  @map("expira_em")
  usadoEm   DateTime? @map("usado_em")
  criadoEm  DateTime  @default(now()) @map("criado_em")

  @@index([usuarioId])
  @@map("redefinicao_senha")
}
```

---

## 4. Convenções da API

- **Prefixo global:** `/api/v1`
- **Autenticação:** JWT access token (15 min) no header `Authorization: Bearer <token>` + refresh token (7 dias) em cookie `httpOnly`, `sameSite=lax`, `secure`.
- **Guards em cascata:** `JwtAuthGuard` → `RolesGuard` (decorator `@Papeis(...)`) → `PolicyGuard` (checagem de posse/escopo por recurso).
- **Paginação:** `?page=1&limite=20` → resposta `{ dados: [], meta: { page, limite, total, totalPaginas } }`. Limite máximo: 100.
- **Ordenação:** `?ordenarPor=criadoEm&ordem=desc`
- **Datas:** a API responde sempre em UTC (`2026-09-14T16:00:00.000Z`, decidido em 24/11/2026) e aceita ISO 8601 com qualquer fuso explícito. Quem mostra a data converte para `America/Sao_Paulo`.
- **Contrato:** `docs/openapi.json`, gerado do código por `pnpm openapi:gerar`.
- **Erro de validação (400):** `detalhes.campos` traz as mensagens por campo, em português, com caminho nos aninhados (`segmentos.0.serie`); `detalhes.mensagens` é a lista corrida.
- **Validação:** `class-validator` + `ValidationPipe` global com `whitelist: true, forbidNonWhitelisted: true, transform: true`.
- **Erros:** filtro de exceção global no formato abaixo.

```json
{
  "statusCode": 409,
  "codigo": "CONFLITO_DE_AGENDA",
  "mensagem": "Existem 2 comunicados conflitantes para o mesmo público.",
  "detalhes": { "conflitos": ["uuid-a", "uuid-b"] },
  "timestamp": "2026-08-16T13:00:00.000Z",
  "caminho": "/api/v1/comunicados/uuid/publicar"
}
```

### 4.1 Códigos de erro de domínio

| Código | HTTP | Quando |
|---|---|---|
| `CREDENCIAIS_INVALIDAS` | 401 | Login incorreto |
| `CONTA_DESATIVADA` | 403 | `ativo = false` |
| `TROCA_DE_SENHA_OBRIGATORIA` | 403 | `precisaTrocarSenha = true` em rota que não seja a de troca |
| `SEM_PERMISSAO` | 403 | Papel insuficiente |
| `NAO_E_AUTOR` | 403 | Grêmio/Admin tentando editar comunicado de terceiro |
| `AGUARDANDO_AUTORIZACAO` | 403 | Grêmio tentando publicar sem aprovação |
| `TRANSICAO_INVALIDA` | 409 | Transição de status não permitida |
| `CONFLITO_DE_AGENDA` | 409 | Conflito detectado e não confirmado |
| `JUSTIFICATIVA_OBRIGATORIA` | 422 | Dispensa sem texto ou com menos de 10 caracteres |
| `DISPENSA_NAO_PERMITIDA` | 422 | Tentativa de desmarcar obrigatório via `DELETE /agenda` |
| `SEGMENTO_VAZIO` | 422 | Segmentação não atinge nenhum aluno |
| `JANELA_INVALIDA` | 422 | `fim <= inicio` ou evento fora da janela de exibição |
| `USUARIO_NAO_ENCONTRADO` | 404 | Id de usuário inexistente ou já excluído |
| `CURSO_NAO_ENCONTRADO` | 404 | Id de curso inexistente |
| `COMUNICADO_NAO_ENCONTRADO` | 404 | Comunicado inexistente ou já excluído |
| `ANO_LETIVO_NAO_ENCONTRADO` | 404 | Ano letivo não cadastrado |
| `EMAIL_EM_USO` | 409 | Outro usuário já usa o e-mail |
| `MATRICULA_EM_USO` | 409 | Matrícula repetida no mesmo ano letivo |
| `CURSO_DUPLICADO` | 409 | Nome ou sigla de curso repetidos; `detalhes.campo` diz qual |
| `CURSO_COM_ALUNOS` | 409 | `DELETE /cursos/:id` com matrículas vinculadas |
| `ANO_LETIVO_DUPLICADO` | 409 | Ano letivo já cadastrado |
| `ANO_LETIVO_NAO_CONFIGURADO` | 409 | Nenhum ano letivo marcado como corrente |
| `PLANILHA_INVALIDA` | 422 | Arquivo de importação ilegível ou em formato não aceito |
| `ANEXO_INVALIDO` | 422 | Anexo inexistente ou já vinculado a outro comunicado; arquivo ausente, vazio, de tipo não aceito ou com conteúdo diferente do tipo informado; mais de 10 anexos no comunicado (§5.5.1) |
| `CONFLITO_NAO_ENCONTRADO` | 404 | Id de conflito inexistente |
| `AUTORIZACAO_NAO_ENCONTRADA` | 404 | Id de solicitação de autorização inexistente |
| `NOTIFICACAO_NAO_ENCONTRADA` | 404 | Id de notificação inexistente, ou de outro usuário |
| `NIVEL_INCOMPATIVEL` | 422 | Marcar na agenda o que não é `OPCIONAL` (ou não tem evento), ou dispensar o que não é `OBRIGATORIO` |
| `RELATORIO_INDISPONIVEL` | 409 | Relatório (§5.9) de comunicado que não está `PUBLICADO` nem `ARQUIVADO`; `detalhes.status` diz qual é |
| `OPERACAO_NA_PROPRIA_CONTA` | 422 | Super Admin desativando ou excluindo a própria conta (§5.2.2) |
| `CURSO_INATIVO` | 422 | Matrícula nova, transferência ou linha de importação para curso desativado (§5.2.2) |
| `CREDENCIAL_INCOMPATIVEL` | 422 | Matrícula para conta que não é de aluno, ou conta de gestão sem e-mail (§5.2.2); `detalhes.campo` diz qual |
| `MUITAS_TENTATIVAS` | 429 | Login ou "esqueci a senha" acima do limite (§5.1.1); `detalhes.tenteNovamenteEmSegundos` diz quanto esperar |

As doze últimas linhas foram incorporadas em 17/08/2026: o CRUD das §5.2 e §5.3
não tinha como responder "curso com alunos vinculados", "e-mail já cadastrado"
nem "id não existe" com os códigos originais. `POST /anos-letivos` com janela
invertida e as cinco validações da §5.4.1 continuam reusando `JANELA_INVALIDA` e
`SEGMENTO_VAZIO` — só se cria código novo quando a tabela realmente não cobre.

`NIVEL_INCOMPATIVEL` entrou em 05/10/2026, com as rotas da §5.8: a tabela não
tinha como responder "este comunicado não é do nível que esta rota aceita", e
reusar `DISPENSA_NAO_PERMITIDA` impediria o front de distinguir os casos.
`CONFLITO_NAO_ENCONTRADO` entrou no mesmo dia, com as rotas da §5.7, seguindo o
padrão dos outros "id não existe". `AUTORIZACAO_NAO_ENCONTRADA` veio com as
rotas da §5.6, pelo mesmo motivo, e `NOTIFICACAO_NAO_ENCONTRADA` com as da §5.10.
`RELATORIO_INDISPONIVEL` entrou em 24/11/2026, com as rotas da §5.9: nenhum
código da tabela dizia "este comunicado ainda não tem o que relatar", e
`TRANSICAO_INVALIDA` falaria de uma transição que ninguém pediu.
`OPERACAO_NA_PROPRIA_CONTA`, `CURSO_INATIVO` e `CREDENCIAL_INCOMPATIVEL`
entraram no mesmo dia, com as regras da §5.2.2 — o último no lugar do
`USUARIO_NAO_ENCONTRADO` (404) que um caso parecido usava, e que dizia "não
existe" sobre um usuário que existe.

---

## 5. Rotas da API

Legenda de acesso: **SA** = Super Admin · **AD** = Admin · **GR** = Grêmio · **AL** = Aluno

### 5.1 Autenticação — `/auth`

| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| POST | `/auth/login` | público | `{ identificador, senha }` → `{ accessToken, usuario }` + cookie de refresh. `identificador` é o e-mail da gestão ou a **matrícula** do aluno. Se `precisaTrocarSenha`, retorna `{ ..., trocaSenhaObrigatoria: true }`. |
| POST | `/auth/refresh` | cookie | Rotaciona o refresh token e devolve novo access token. |
| POST | `/auth/logout` | autenticado | Revoga o refresh token atual. |
| GET | `/auth/eu` | autenticado | Perfil do usuário logado + permissões efetivas. Usar no layout do Next. |
| POST | `/auth/trocar-senha` | autenticado | `{ senhaAtual, novaSenha }`. Zera `precisaTrocarSenha`. |
| POST | `/auth/senha/esqueci` | público | `{ identificador }`, o mesmo do login. Sempre responde 202 (não vaza existência de conta). Cai na fila do Super Admin: não há envio de e-mail. |
| POST | `/auth/senha/redefinir` | público | `{ token, novaSenha }` |

#### 5.1.1 Limite de tentativas

Decidido em 24/11/2026. Vale em `POST /auth/login` e `POST /auth/senha/esqueci`,
por minuto e em contadores separados: 5 por IP + identificador e 100 por IP.
O teto por IP é folgado porque a escola inteira sai pela mesma conexão. A conta
nunca é bloqueada. Os dois números se ajustam pelo `.env`.

#### 5.1.2 Primeiro Super Admin

Decidido em 01/12/2026. Numa instalação nova ele nasce por um comando no
servidor (`pnpm super-admin:criar`), com senha provisória exibida uma vez e troca
obrigatória. O comando recusa se já existir um Super Admin, mesmo desativado.
Grava `USUARIO_CRIADO` com `atorId` nulo.

#### 5.1.3 `GET /saude`

Pública, para healthcheck e monitoramento: `200 { "status": "OK", "banco": true }`
ou `503 { "status": "INDISPONIVEL", "banco": false }`.

### 5.2 Usuários — `/usuarios` (SA)

| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| GET | `/usuarios` | SA | Filtros: `papel`, `cursoId`, `serie`, `turno`, `ativo`, `busca`, paginação. |
| GET | `/usuarios/:id` | SA | Detalhe + perfil de aluno quando houver. |
| POST | `/usuarios` | SA | Cria conta. Para `ALUNO`, exige `matricula, cursoId, serie, turno, anoLetivo` e o `email` é opcional; para gestão, o `email` é obrigatório. Gera senha provisória. |
| POST | `/usuarios/importar` | SA | Upload CSV/XLSX em lote. Retorna `{ criados, matriculados, ignorados, erros: [{ linha, motivo }] }`. **Rota crítica** — é como a escola inteira entra no sistema. |
| GET | `/usuarios/importar/modelo` | SA | Baixa o CSV modelo. |
| PATCH | `/usuarios/:id` | SA | Atualiza nome, curso, série, turno. |
| PATCH | `/usuarios/:id/credenciais` | SA | Altera e-mail e/ou matrícula (`{ email?, matricula? }`, ao menos um). Invalida sessões ativas. Ver §5.2.2. |
| POST | `/usuarios/:id/resetar-senha` | SA | Gera senha provisória e marca `precisaTrocarSenha`. |
| PATCH | `/usuarios/:id/status` | SA | `{ ativo: boolean }` |
| DELETE | `/usuarios/:id` | SA | Soft delete. Anonimiza e-mail, mantém histórico de agenda para auditoria. |
| GET | `/usuarios/:id/agenda` | SA | Agenda de um aluno específico (auditoria). |
| GET | `/usuarios/entregas-pendentes` | SA | Fila de credenciais a entregar em mãos. Fora da redação original; ver §10, item 3. |
| POST | `/usuarios/entregas-pendentes/:id/concluir` | SA | Fecha uma pendência resolvida por fora. |

`matriculados` são as contas que já existiam e ganharam matrícula no ano
informado. É o que faz a virada de ano funcionar: sem esse quarto contador,
reimportar a escola em 2027 marcaria todo mundo como `ignorados` e não criaria
matrícula nenhuma. Quem decide se uma linha pode matricular é o papel da
**conta**, não o da planilha: um arquivo marcando `ALUNO` no e-mail de um gestor
é ignorado, nunca matricula o gestor.

#### 5.2.1 Anos letivos — `/anos-letivos`

Fora da redação original. Nasceu da decisão do §10, item 2: o ano corrente é
dado virado pela secretaria no painel, não variável de ambiente.

| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| GET | `/anos-letivos` | autenticado | Lista todos os anos cadastrados. |
| GET | `/anos-letivos/corrente` | autenticado | O ano vigente. `409 ANO_LETIVO_NAO_CONFIGURADO` se não houver nenhum. |
| POST | `/anos-letivos` | SA | `{ ano, inicioEm, fimEm }`. Janela invertida → `JANELA_INVALIDA`. |
| PATCH | `/anos-letivos/:ano` | SA | Ajusta a janela. |
| POST | `/anos-letivos/:ano/tornar-corrente` | SA | A virada de ano. Em transação: tira o `corrente` do anterior e põe neste. |

> **Invariante frágil:** "exatamente um ano corrente" é garantido pelo
> `AnosLetivosService`, não pelo banco — o Postgres precisaria de índice único
> parcial, que o Prisma não declara. Esse service é o **único escritor
> autorizado** da coluna `corrente`.

#### 5.2.2 O que as §5.2 e §5.3 não diziam

Decidido em 24/11/2026, com o dono do projeto.

- **Ninguém desativa nem exclui a própria conta.** `PATCH /usuarios/:id/status`
  com `ativo: false` e `DELETE /usuarios/:id` no próprio id respondem
  `422 OPERACAO_NA_PROPRIA_CONTA`. É o que protege o último Super Admin: só um
  SA ativo age sobre um SA, então o último nunca consegue se derrubar.
- **Reativar um aluno repõe a agenda dele.** `PATCH /usuarios/:id/status` com
  `ativo: true` refaz os obrigatórios vigentes da matrícula mais recente, como
  na transferência de turma — e o aluno é avisado deles (§5.10.1).
- **`PATCH /usuarios/:id/credenciais` troca também a matrícula**, para corrigir
  erro de digitação da secretaria, e aceita `email: null` para tirar o e-mail
  de um aluno. Pelo menos um dos dois precisa vir (senão `400`). Matrícula em
  conta que não é de aluno, ou gestão sem e-mail, é
  `422 CREDENCIAL_INCOMPATIVEL`. A matrícula nova não pode existir em conta
  nenhuma, nem excluída (`409 MATRICULA_EM_USO`); a antiga fica livre, porque
  quem troca é a correção de um número que nunca foi de ninguém. O log de
  `USUARIO_CREDENCIAIS_ALTERADAS` guarda e-mail e matrícula, antes e depois.
- **Desativar um curso é parar de oferecê-lo.** Quem já está matriculado nele
  continua recebendo tudo normalmente, até se formar. Matrícula nova
  (`POST /usuarios`), transferência para ele (`PATCH /usuarios/:id`) e linha de
  importação que criaria matrícula nele respondem `422 CURSO_INATIVO` — na
  importação, como erro da linha. Mudar só série ou turno de quem já está no
  curso desativado continua permitido.
- **`GET /cursos?incluirInativos=true`** traz também os desativados, com
  `ativo: false` — o Super Admin precisa deles para reativar, e a gestão para
  segmentar as turmas que restam. Sem o parâmetro, só os ativos (§5.3).

### 5.3 Cursos e segmentação — `/cursos`, `/segmentos`

| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| GET | `/cursos` | autenticado | Lista de cursos ativos. `?incluirInativos=true` traz também os desativados (§5.2.2). |
| POST | `/cursos` | SA | `{ nome, sigla }` |
| PATCH | `/cursos/:id` | SA | |
| DELETE | `/cursos/:id` | SA | Bloqueia se houver alunos vinculados → `409`. |
| POST | `/segmentos/previa` | SA/AD/GR | `{ segmentos: [...] }` → `{ totalAlunos, quebraPorCurso: [...] }`. Chamar no formulário de comunicado para mostrar o alcance antes de publicar. |

### 5.4 Comunicados — `/comunicados`

| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| GET | `/comunicados` | todos | **Escopo por papel.** Aluno vê só `PUBLICADO` dentro da janela de exibição e do seu segmento. SA/AD/GR veem tudo. Filtros: `status`, `nivel`, `autorId`, `cursoId`, `serie`, `turno`, `de`, `ate`, `busca`. |
| GET | `/comunicados/meus` | AD/GR | Atalho para `autorId = usuário logado`. |
| GET | `/comunicados/:id` | todos | Aluno só acessa se estiver no público-alvo e publicado. |
| POST | `/comunicados` | AD/GR | Cria em `RASCUNHO`. Corpo na seção 5.4.1. |
| PATCH | `/comunicados/:id` | autor / SA | Editável em `RASCUNHO`, `REJEITADO` e `PUBLICADO`. Editar publicado re-executa detecção de conflito e re-sincroniza a agenda. |
| DELETE | `/comunicados/:id` | autor / SA | Soft delete. Se publicado, remove itens de agenda e resolve conflitos abertos. |
| POST | `/comunicados/:id/publicar` | AD (ou GR com `AUTORIZADO`) | Ver seção 6.2. Aceita `{ confirmarConflitos?: string[] }`. |
| POST | `/comunicados/:id/despublicar` | autor / SA | Volta a `RASCUNHO`, limpa agendas. |
| POST | `/comunicados/:id/arquivar` | autor / SA | Encerra antecipadamente; mantém histórico da agenda. |
| POST | `/comunicados/:id/duplicar` | AD/GR | Cria rascunho a partir de um existente. |
| POST | `/comunicados/verificar-conflitos` | AD/GR | **Dry-run.** Body igual ao de criação (+ `comunicadoId?` ao editar). Retorna conflitos potenciais sem persistir nada. Chamar em `onBlur` dos campos de data/segmento. |
| GET | `/comunicados/:id/conflitos` | AD/GR/SA | Conflitos abertos e resolvidos daquele comunicado. |

#### 5.4.1 Corpo de `POST /comunicados`

```jsonc
{
  "titulo": "Simulado ENEM",
  "corpo": "<markdown>",               // até 10.000 caracteres (01/12/2026)
  "nivel": "OBRIGATORIO",              // INFORMATIVO | OPCIONAL | OBRIGATORIO
  "inicioExibicao": "2026-09-01T08:00:00-03:00",
  "fimExibicao":    "2026-09-14T23:59:00-03:00",
  "inicioEvento":   "2026-09-14T13:00:00-03:00",  // null se não houver evento
  "fimEvento":      "2026-09-14T17:00:00-03:00",
  "local": "Bloco C — salas 12 a 18",
  "segmentos": [
    { "cursoId": null, "serie": "TERCEIRO", "turno": "TARDE" }
  ],
  "anexosIds": ["uuid-do-upload"]
}
```

**Validações obrigatórias:**
1. `fimExibicao > inicioExibicao`
2. Se `inicioEvento` presente → `fimEvento > inicioEvento`
3. Evento deve estar contido na janela de exibição (senão o aluno tem algo na agenda que não consegue abrir)
4. `nivel = OBRIGATORIO` exige `inicioEvento` preenchido
5. `segmentos` com pelo menos 1 item e alcance > 0 alunos

### 5.5 Anexos — `/uploads`

| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| POST | `/uploads` | AD/GR/SA | `multipart/form-data`. Aceita `image/png`, `image/jpeg`, `image/webp`, `application/pdf`. Máx. 5 MB. Retorna `{ id, url, mimeType }`. Vincular ao comunicado depois via `anexosIds`. |
| DELETE | `/uploads/:id` | autor / SA | Remove upload órfão. |
| GET | `/uploads/:id/arquivo` | autenticado | O conteúdo do anexo. Acrescentada em 05/10/2026 — ver §5.5.1. |

#### 5.5.1 O que a tabela da §5.5 não dizia

Decidido em 05/10/2026, ao implementar as rotas.

- **O arquivo fica no disco do servidor**, na pasta de `UPLOADS_DIR`, atrás da
  interface `ArmazenamentoDeArquivos`. O nome em disco é o id do anexo; o nome
  original fica só no banco. **A pasta precisa entrar no backup junto com o
  banco** — ver `docs/pendencias-tecnicas.md`, item 14.
- **O download exige login.** `url` aponta para `GET /uploads/:id/arquivo`, e
  não para uma pasta pública: anexo de rascunho ou de comunicado segmentado não
  pode abrir para quem só tem o link. Gestão baixa qualquer anexo; aluno só o
  de comunicado que consegue abrir (mesma regra de `GET /comunicados/:id`).
  Consequência para o front: `<img src>` direto não funciona — é preciso buscar
  com o token e montar um `blob:`.
- **"Autor" do upload é quem enviou**, gravado em `Anexo.enviadoPorId`. Outro
  gestor recebe `403 NAO_E_AUTOR`. Anexo sem dono registrado só sai pelo Super
  Admin.
- **`DELETE /uploads/:id` só remove órfão.** Anexo já vinculado responde
  `422 ANEXO_INVALIDO`; ele sai pelo `PATCH` do comunicado.
- **O tipo é conferido pelo conteúdo**, não só pelo `Content-Type`: os primeiros
  bytes precisam ser de PNG, JPEG, WebP ou PDF **e** bater com o tipo informado.
  Qualquer divergência é `422 ANEXO_INVALIDO`.
- **O campo do multipart chama `arquivo`**, como em `POST /usuarios/importar`.
- **Acima de 5 MB a resposta é `413`**, sem código de domínio: quem corta é o
  parser do multipart, antes de a requisição chegar à regra de negócio.
- **Anexo inexistente é `422 ANEXO_INVALIDO`** também no `GET` e no `DELETE` —
  é o que a tabela 4.1 já dizia ("anexo inexistente"), em vez de um código 404
  novo.
- **No máximo 10 anexos por comunicado.** Acima disso, `422 ANEXO_INVALIDO`.

### 5.6 Autorizações do grêmio — `/autorizacoes`

| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| POST | `/comunicados/:id/autorizacao` | GR | Solicita autorização. `RASCUNHO` → `AGUARDANDO_AUTORIZACAO`. Notifica todos os SA. |
| DELETE | `/comunicados/:id/autorizacao` | GR (autor) | Cancela a própria solicitação. Volta a `RASCUNHO`. |
| GET | `/autorizacoes` | SA | Fila de revisão. Filtros: `status`, `solicitanteId`, `de`, `ate`. Ordenar por `solicitadoEm asc`. |
| GET | `/autorizacoes/:id` | SA/GR (autor) | Detalhe da solicitação + preview completo do comunicado + conflitos já detectados. |
| POST | `/autorizacoes/:id/aprovar` | SA | `{ observacao? }`. → `AUTORIZADO`. Notifica o grêmio. **Não publica automaticamente** — o grêmio ainda precisa chamar `/publicar`. |
| POST | `/autorizacoes/:id/recusar` | SA | `{ parecer }` (obrigatório). → `REJEITADO`. Grêmio pode editar e reenviar. |
| GET | `/autorizacoes/contagem` | SA | `{ pendentes: n }` para o badge do menu. |

> **Regra:** após aprovação, qualquer `PATCH` no comunicado o devolve para `RASCUNHO` e invalida a autorização. Impede que o grêmio aprove um texto e publique outro.

#### 5.6.1 O que a tabela da §5.6 não dizia

Decidido em 05/10/2026, ao implementar as rotas.

- **Qualquer membro do grêmio solicita autorização de qualquer rascunho do
  grêmio**, e fica registrado como `solicitante`. Não precisa ser o autor do
  comunicado. **Só quem solicitou cancela** (`403 NAO_E_AUTOR` para os outros).
  Publicar continua sendo só do autor (§7).
- **Só comunicado cujo autor é do grêmio passa por autorização.** Rascunho de
  Admin ou de Super Admin responde `403 SEM_PERMISSAO`: eles publicam direto.
- **A `observacao` de `/aprovar` é guardada em `parecer`.** A tabela não tem
  coluna própria, e os dois textos nunca coexistem. A resposta expõe um campo
  só, `parecer`: obrigatório na recusa, opcional (pode vir `null`) na aprovação.
- **`parecer` da recusa é obrigatório, sem tamanho mínimo.** Vazio ou ausente é
  `400`.
- **Recusado só volta à fila depois de editado.** É a seta "(GR: editar) →
  RASCUNHO" da §6.1: o `PATCH` de um `REJEITADO` o devolve para `RASCUNHO`, e só
  de `RASCUNHO` se solicita autorização. Solicitar um `REJEITADO` direto é
  `409 TRANSICAO_INVALIDA`.
- **Cada pedido é uma solicitação nova.** As anteriores — aprovadas, recusadas,
  canceladas — ficam como histórico e nunca são reabertas. Uma aprovação
  invalidada por edição continua `APROVADA` no histórico; o que deixa de valer
  é o status do comunicado.
- **Só solicitação `PENDENTE` é aprovada, recusada ou cancelada.** Nas outras,
  `409 TRANSICAO_INVALIDA`.
- **Excluir um comunicado que está na fila cancela a solicitação.**
- **"Conflitos já detectados", em `GET /autorizacoes/:id`, são os que a
  publicação encontraria naquele momento** — o mesmo resultado do dry-run da
  §5.4, no formato do `409` da §6.2. O comunicado ainda não foi publicado,
  então não existe `Conflito` registrado para mostrar.
- **`GET /autorizacoes/:id` é de quem solicitou e do autor do comunicado**, além
  do Super Admin. A resposta traz `preview` (o comunicado como em
  `GET /comunicados/:id`, ou `null` se foi excluído) e `conflitos`.
- **`GET /autorizacoes` não filtra por status sozinho.** Sem `?status=`, vem o
  histórico inteiro, do mais antigo para o mais novo; a fila propriamente dita
  é `?status=PENDENTE`. `de`/`ate` recortam por `solicitadoEm`.

### 5.7 Conflitos — `/conflitos`

| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| GET | `/conflitos` | AD/GR/SA | AD/GR veem conflitos que envolvem comunicados seus; SA vê todos. Filtro `status`. |
| GET | `/conflitos/:id` | envolvidos / SA | Os dois comunicados lado a lado + `alunosAfetados` + sobreposição de horário em minutos. |
| POST | `/conflitos/:id/ciente` | envolvidos | Marca a notificação como vista; o conflito segue `PENDENTE`. Ver §5.7.1. |
| POST | `/conflitos/:id/autorizar-convivencia` | SA | `{ observacao }`. → `CONVIVENCIA_AUTORIZADA`. Válvula de escape quando os dois eventos realmente podem coexistir. |
| GET | `/conflitos/contagem` | AD/GR/SA | Badge de pendências. |

> Não existe rota "resolver conflito". A resolução é **consequência**: editar horário/segmento ou excluir um dos comunicados dispara a reavaliação, e o conflito vira `RESOLVIDO` sozinho.

#### 5.7.1 O que as §5.7, §6.2 e §6.3 não diziam

Decidido em 05/10/2026, ao implementar a detecção.

- **`POST /conflitos/:id/ciente` marca como lidas as notificações que o usuário
  tem sobre aquele conflito** e responde `204`. Só os dois autores; o conflito
  não muda. Implementada em 05/10/2026, com as notificações — até então não
  havia o que marcar. `Conflito` não tem coluna de "ciente": a notificação é
  achada pelo `linkRelativo`, que carrega o id do conflito (§5.10.1).
- **A convivência autorizada continua valendo depois de uma edição.** Enquanto
  os dois comunicados se sobrepuserem, o par segue `CONVIVENCIA_AUTORIZADA` e a
  edição não pede confirmação de novo; só `alunosAfetados` é recalculado. Se
  deixarem de se sobrepor, o registro **não** vira `RESOLVIDO` — a §6.3 só
  resolve `PENDENTE`.
- **`observacao` é obrigatória, sem tamanho mínimo**, em
  `autorizar-convivencia`. Vazia ou ausente é `400`. Só conflito `PENDENTE`
  pode ser autorizado; nos outros status, `409 TRANSICAO_INVALIDA`.
- **Só sobreposição nova pede confirmação.** É a leitura de "novas
  sobreposições" da §6.3: par que já tem conflito `PENDENTE` ou
  `CONVIVENCIA_AUTORIZADA` não volta no `409` — senão corrigir o título de um
  comunicado em conflito exigiria confirmar tudo de novo. Par `RESOLVIDO` que
  volta a se sobrepor **é** novo: pede confirmação e o mesmo registro volta a
  `PENDENTE` (o par é único no banco).
- **`PATCH /comunicados/:id` aceita `confirmarConflitos`**, como o `publicar`.
  Só tem efeito em comunicado `PUBLICADO`; editar rascunho nunca responde `409`.
- **A é o que já estava publicado; B é o que agiu por cima** — quem publicou
  ou quem editou. Numa edição, isso vale mesmo que B tenha sido publicado
  antes de A: o que importa é quem criou a sobreposição.
- **Quem resolve um conflito é quem fez a mudança.** `resolvidoPor` recebe o
  usuário que editou, despublicou, arquivou ou excluiu; em
  `CONVIVENCIA_AUTORIZADA`, o Super Admin que autorizou.
- **As desigualdades de horário são estritas**, como no SQL da §6.2: evento
  que termina às 15h não conflita com outro que começa às 15h.
  `minutosSobrepostos` arredonda para cima, então nunca é zero num conflito.
- **`alunosAfetados` conta quem está nos dois públicos ao mesmo tempo**, e pode
  ser zero: a regra da §6.2 é sobre os segmentos se cruzarem, não sobre haver
  aluno matriculado no cruzamento.
- **`segmentosEmComum` é a interseção dos dois públicos**, um item por recorte:
  `{ cursoId, curso, serie, turno }`, com `curso` valendo o nome do curso ou
  `"Todos"`, e `serie`/`turno` nulos quando o recorte não filtra por eles.
- **O dry-run só exige `segmentos`.** A rota é chamada com o formulário pela
  metade; os outros campos do corpo de criação são aceitos e ignorados. Sem
  datas de evento, a resposta é `{ "conflitos": [] }`. Com `comunicadoId`, o
  resultado é o que a edição pediria para confirmar.
- **`GET /conflitos` é paginado** (§4) e ordenado por `detectadoEm`.
  `GET /conflitos/contagem` responde `{ "pendentes": n }`, no mesmo escopo da
  lista. `GET /comunicados/:id/conflitos` devolve uma lista simples.

### 5.8 Agenda do aluno — `/agenda`

| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| GET | `/agenda` | AL | `?de=&ate=&visao=mes\|semana\|lista&incluirDispensados=true`. Retorna itens com comunicado embutido. |
| GET | `/agenda/proximos` | AL | Próximos 5 itens confirmados. Para o dashboard. |
| GET | `/agenda/exportar.ics` | AL | Feed iCalendar dos itens `CONFIRMADO`. |
| POST | `/comunicados/:id/agenda` | AL | Marca na agenda. Só para `OPCIONAL`. Idempotente. |
| DELETE | `/comunicados/:id/agenda` | AL | Desmarca. **Retorna `422 DISPENSA_NAO_PERMITIDA` se o nível for `OBRIGATORIO`** — o cliente deve redirecionar para o fluxo de dispensa. |
| POST | `/comunicados/:id/dispensa` | AL | `{ justificativa }` (mín. 10 caracteres). Status vira `DISPENSADO`. Notifica o autor. |
| DELETE | `/comunicados/:id/dispensa` | AL | Cancela a dispensa; volta a `CONFIRMADO` e limpa a justificativa. |
| POST | `/comunicados/:id/leitura` | AL | Marca `lidoEm`. Para o contador de "não lidos". |

#### 5.8.1 O que significa "estar na agenda"

Decidido em 21/09/2026, porque a §5.8 pedia duas coisas que a §2.3 não fechava.

**`lidoEm` mora em `ItemAgenda`, mas `INFORMATIVO` não vai para a agenda.** Ler
um comunicado informativo — ou um opcional que o aluno não marcou — precisa
criar a linha onde a data vai morar. Para que essa linha não vire uma entrada de
agenda que ninguém pediu, `ItemAgenda` ganhou `marcadoEm`:

| `automatico` | `marcadoEm` | O que é | Aparece na agenda? |
|:--:|:--:|---|:--:|
| `true` | — | Veio do fan-out de um `OBRIGATORIO` (§2.4) | **Sim** |
| `false` | preenchido | O aluno marcou um `OPCIONAL` (§2.3) | **Sim** |
| `false` | `null` | Só registro de leitura | **Não** |

A regra, em uma linha: **o item está na agenda se, e somente se,
`automatico = true` ou `marcadoEm != null`.** `GET /agenda`,
`GET /agenda/proximos` e `GET /agenda/exportar.ics` filtram por ela;
`POST /comunicados/:id/agenda` preenche `marcadoEm` e o `DELETE` correspondente
o zera — sem apagar a linha, para não perder o `lidoEm`.

Um item de leitura pura nunca é `DISPENSADO` e nunca tem `justificativa`:
dispensa é ato sobre `OBRIGATORIO`, que sempre nasce `automatico = true`.

**`GET /agenda/exportar.ics` é montado à mão**, sem biblioteca. O `VEVENT` que
esta rota precisa tem seis campos — `UID`, `DTSTAMP`, `DTSTART`, `DTEND`,
`SUMMARY` e `LOCATION` — e a RFC 5545 pede pouco mais que isso: `BEGIN`/`END`,
`VERSION:2.0`, `PRODID`, datas em UTC no formato `YYYYMMDDTHHMMSSZ`, linhas
terminadas em CRLF e escape de vírgula, ponto-e-vírgula e quebra de linha no
`SUMMARY` e no `LOCATION`. Só entram itens `CONFIRMADO` com `inicioEvento` não
nulo.

#### 5.8.2 O que a tabela da §5.8 não dizia

Decidido em 05/10/2026, ao implementar as rotas.

- **`GET /agenda` recorta por `de`/`ate`, e `visao` não muda a resposta.**
  `de`/`ate` casam com itens cujo **evento** cruza o intervalo; sem os dois, vem
  a agenda inteira. `visao` é validado (`mes`, `semana` ou `lista`) por ser
  contrato da rota, mas montar o calendário é do front. A resposta é uma lista
  simples, ordenada pelo início do evento, **sem paginação**.
  `incluirDispensados` é `false` por padrão.
- **Marcar na agenda exige `OPCIONAL` com evento.** Qualquer outro nível — e
  `OPCIONAL` sem `inicioEvento`, pela §2.1 — responde `422 NIVEL_INCOMPATIVEL`.
  Dispensar o que não é `OBRIGATORIO` responde o mesmo código.
- **Dispensar o que já está `DISPENSADO` troca a justificativa** e mantém o
  `dispensadoEm` da primeira dispensa.
- **O aluno só age sobre o que consegue abrir.** As cinco rotas sob
  `/comunicados/:id` aplicam a regra de leitura de `GET /comunicados/:id`:
  publicado, dentro da janela de exibição e direcionado à turma dele. Fora
  disso, `403 SEM_PERMISSAO`.
- **Os dois `DELETE` são idempotentes** e respondem `204`: desmarcar o que não
  estava marcado, ou cancelar dispensa que não existe, não é erro.
- **Vale a primeira leitura.** `POST /comunicados/:id/leitura` chamado de novo
  não move `lidoEm`.
- **A justificativa é aparada antes de contar** os 10 caracteres; só espaços
  responde `422 JUSTIFICATIVA_OBRIGATORIA`.
- **`GET /agenda/proximos` conta o evento que ainda não terminou**: o que está
  em andamento continua na lista até `fimEvento`.

#### 5.8.3 Histórico, cancelamento e o que o aluno ainda abre

Decidido em 24/11/2026, com o dono do projeto.

- **O fan-out nunca apaga o que o aluno fez.** Quando um obrigatório deixa de
  valer para alguém — transferência de turma, edição que encolhe o público,
  troca de `OBRIGATORIO` para outro nível —, o item sem interação é apagado; o
  que tem leitura, marcação ou dispensa só sai da agenda
  (`automatico = false`, `marcadoEm = null`) e a linha fica, com `lidoEm`,
  `justificativa` e `dispensadoEm`. Na volta a `OPCIONAL`, quem tinha marcado
  o comunicado antes de ele virar obrigatório continua marcado. A §10, item 6,
  manda guardar as justificativas, e o relatório (§5.9.1) as mostra.
- **Transferência e reativação não mexem em comunicado encerrado.** Só sai da
  agenda o obrigatório da turma antiga que ainda está em exibição; o que já
  acabou é histórico.
- **Arquivar antes do evento é cancelá-lo.** O item continua em
  `GET /agenda`, como histórico, mas sai de `GET /agenda/proximos`, e o `.ics`
  o manda com `STATUS:CANCELLED` (e `SEQUENCE:1`), que é como o calendário do
  aluno sabe que deve tirá-lo. Quem tinha o evento na agenda é avisado
  (`EVENTO_CANCELADO`, §5.10.1). Arquivar depois que o evento aconteceu —
  inclusive pela rotina de fim da exibição (§6.5) — não cancela nada.
- **Cada item da agenda traz `comunicado.status` e `comunicado.eventoCancelado`**
  — este, verdadeiro quando o comunicado foi arquivado antes de o evento
  começar.
- **O aluno abre o que está na agenda dele**, mesmo fora da janela de exibição
  ou já arquivado: `GET /comunicados/:id`, os anexos e
  `POST /comunicados/:id/leitura` aceitam. **Agir é outra regra:** marcar,
  desmarcar, dispensar e cancelar dispensa continuam exigindo comunicado
  publicado, em exibição e direcionado à turma dele (§5.8.2); fora disso,
  `403 SEM_PERMISSAO`.
- **Ler um comunicado marca como lidas as notificações dele** — inclusive as
  que chegaram depois da primeira leitura, como uma mudança de horário.
- **Marcar um `OPCIONAL` que carrega uma dispensa antiga** (de quando era
  obrigatório) volta o item a `CONFIRMADO` e apaga a justificativa: o aluno
  acabou de dizer que vai.

### 5.9 Relatórios de engajamento — `/comunicados/:id/...`

| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| GET | `/comunicados/:id/participantes` | autor / SA | Lista paginada de alunos com `status`, `justificativa`, `lidoEm`. Filtros: `status`, `cursoId`, `serie`, `turno`, `busca`. |
| GET | `/comunicados/:id/participantes/exportar` | autor / SA | CSV/XLSX da mesma lista. |
| GET | `/comunicados/:id/metricas` | AD/GR/SA | `{ alcance, confirmados, dispensados, lidos, taxaLeitura, quebraPorTurma: [...] }` |

> **Decisão de escopo:** o enunciado diz que autores veem a lista dos seus comunicados. Recomendo permitir a **leitura de qualquer comunicado** para AD/GR (já previsto), mas manter `participantes` restrito ao autor + SA — a lista nominal de quem dispensou algo, com justificativa, é o dado mais sensível do sistema.

#### 5.9.1 O que a tabela da §5.9 não dizia

Decidido em 24/11/2026, ao implementar as rotas.

- **O `status` de cada aluno é derivado do nível**, e não o `ItemAgenda.status`
  cru — a leitura pura de um `OPCIONAL` cria item `CONFIRMADO` sem o aluno ter
  marcado nada (§5.8.1), e quem nunca abriu um `INFORMATIVO` nem tem item:

  | Nível | `status` possíveis |
  |---|---|
  | `OBRIGATORIO` | `CONFIRMADO`, `DISPENSADO` |
  | `OPCIONAL` | `CONFIRMADO` (marcou: `marcadoEm` preenchido), `NAO_MARCADO` |
  | `INFORMATIVO` | `null` — só a leitura (`lidoEm`) conta |

  Um item `DISPENSADO` é sempre `DISPENSADO`, qualquer que seja o nível de
  hoje: é o registro de um ato do aluno.
- **Quem entra na lista:** o público atual (as matrículas que o comunicado
  alcança hoje, no ano letivo dele) **mais** quem saiu do público e deixou
  registro — leitura, marcação ou dispensa —, com `noPublicoAtual: false`.
  Transferido, desativado e excluído continuam aparecendo com a dispensa que
  fizeram, porque a §10, item 6, manda guardar as justificativas. Item
  automático intocado não é registro: quem saiu sem ter feito nada sai da lista.
- **As métricas contam só o público atual.** `alcance` é o tamanho dele, e as
  taxas são sobre ele.
- **Só há relatório de `PUBLICADO` e `ARQUIVADO`.** Nos outros status ninguém
  tem agenda ainda; as três rotas respondem `409 RELATORIO_INDISPONIVEL`. Para
  ver o alcance antes de publicar existe `POST /segmentos/previa`.
- **Gestor que não é o autor recebe `403 NAO_E_AUTOR`** em `participantes` e
  `exportar` — é a regra de posse da edição. `metricas` é de qualquer gestor:
  só tem números.
- **Filtros de `participantes` e `exportar`:** `status` (`CONFIRMADO`,
  `DISPENSADO`, `NAO_MARCADO`), `lido` (`true`/`false`), `cursoId`, `serie`,
  `turno` (da matrícula do aluno no ano do comunicado) e `busca` (nome, sem
  acento nem caixa, ou matrícula). `ordenarPor` aceita `nome` (padrão),
  `turma`, `status` e `lidoEm`; `ordem` é `asc` por padrão, e o que não tem
  valor (não leu, sem status) vai sempre para o fim.
- **Cada participante** traz `aluno { id, nome, matricula, ativo }`,
  `turma { codigo, cursoId, curso, serie, turno }` (`codigo` no formato da
  escola: `DS1M`, `ADM2T`), `status`, `justificativa` e `dispensadoEm` (só
  quando `DISPENSADO`), `marcadoEm`, `lidoEm` e `noPublicoAtual`.
- **`GET /metricas`** responde `{ comunicadoId, nivel, status, alcance,
  confirmados, dispensados, naoMarcados, lidos, taxaLeitura, quebraPorTurma }`.
  `taxaLeitura` é `lidos / alcance`, de 0 a 1, com quatro casas (zero sem
  alcance). `quebraPorTurma` repete os números por turma, ordenada pelo código.
- **A exportação é a mesma lista**, com os mesmos filtros e sem página.
  `?formato=xlsx` (padrão) ou `csv`. O CSV sai no formato que o Excel em
  português abre direto: separador `;`, UTF-8 com BOM e CRLF. Colunas:
  Matrícula, Nome, Turma, Status, Lido em, Marcado em, Dispensado em,
  Justificativa, No público atual, Conta ativa — datas em
  `dd/mm/aaaa hh:mm`, no fuso da escola.
- **A planilha leva a justificativa**, e por isso **cada exportação grava
  `PARTICIPANTES_EXPORTADOS` no log de auditoria** (§5.11.1): quem baixou, o
  formato, os filtros e a quantidade de linhas — nunca o conteúdo. A resposta
  vem com `Cache-Control: private, no-store`.
- **Célula que começa com `=`, `+`, `-`, `@`, tab ou CR ganha um apóstrofo na
  frente** (injeção de fórmula, recomendação da OWASP). A justificativa é texto
  livre do aluno e, sem isso, viraria fórmula ao abrir a planilha.

### 5.10 Notificações — `/notificacoes`

| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| GET | `/notificacoes` | autenticado | `?apenasNaoLidas=true`, paginado. |
| GET | `/notificacoes/contagem` | autenticado | `{ naoLidas: n }` |
| PATCH | `/notificacoes/:id/lida` | dono | |
| POST | `/notificacoes/marcar-todas-lidas` | dono | |

**Tipos de notificação:**

| Tipo | Destinatário | Gatilho |
|---|---|---|
| `AUTORIZACAO_SOLICITADA` | todos os SA | Grêmio solicita autorização |
| `AUTORIZACAO_APROVADA` / `AUTORIZACAO_RECUSADA` | autor (GR) | Decisão do SA |
| `CONFLITO_DETECTADO` | autor do comunicado **anterior** | Publicação forçada por cima |
| `CONFLITO_RESOLVIDO` | ambos os autores | Sobreposição deixou de existir |
| `DISPENSA_REGISTRADA` | autor | Aluno dispensou obrigatório |
| `COMUNICADO_OBRIGATORIO` | alunos do segmento | O aluno ganhou um obrigatório na agenda (§5.10.1) |
| `EVENTO_CANCELADO` | alunos com o evento na agenda | Comunicado publicado arquivado, despublicado ou excluído antes do evento |
| `EVENTO_ALTERADO` | alunos com o evento na agenda | Data, horário ou local do evento de um publicado mudou |

#### 5.10.1 O que a tabela da §5.10 não dizia

Decidido em 05/10/2026, ao implementar as rotas.

- **Notificação é só dentro do sistema.** Não há e-mail nem push (§10, item 3);
  o front consulta `/notificacoes/contagem` a cada 60s (§10, item 4).
- **Ela nasce na mesma transação do fato que a causou.** Publicação barrada
  por conflito, dispensa recusada, qualquer escrita desfeita: a notificação
  não existe.
- **A decisão de uma autorização avisa quem solicitou e o autor do
  comunicado.** Se forem a mesma pessoa, uma notificação só.
- **`DISPENSA_REGISTRADA` é enviada a cada `POST /dispensa`**, inclusive quando
  o aluno só troca a justificativa. O texto da justificativa nunca vai na
  notificação.
- **`CONFLITO_DETECTADO` não é enviada a quem causou o conflito.** Quem publica
  por cima do próprio comunicado acabou de confirmar o aviso no `409`.
- **`COMUNICADO_OBRIGATORIO` é enviada sempre que o aluno ganha um
  obrigatório na agenda** e o evento ainda não terminou (decidido em
  24/11/2026): na publicação, e também quando ele chega depois — matrícula
  nova, reativação, transferência de turma, edição que amplia o público ou que
  transforma o comunicado em obrigatório. Quem já tinha o item não é avisado
  de novo. Sai do fan-out (§2.4), num lugar só.
- **`EVENTO_CANCELADO`** vai a quem tinha o evento na agenda e `CONFIRMADO` —
  quem dispensou, não — quando o comunicado publicado é arquivado,
  despublicado ou excluído antes de o evento começar. Aponta para `/agenda`.
- **`EVENTO_ALTERADO`** vai a quem tinha o evento na agenda e `CONFIRMADO`
  quando uma edição muda `inicioEvento`, `fimEvento` ou `local` de um
  publicado cujo evento ainda não terminou. Quem entra no público pela mesma
  edição recebe `COMUNICADO_OBRIGATORIO`, já com o horário novo, e não este.
  Mudar só título ou corpo não avisa ninguém.
- **Cada notificação diz de que fala:** `entidade` (`Comunicado`, `Conflito` ou
  `SolicitacaoAutorizacao`) e `entidadeId`, além do link. É por eles que
  `POST /conflitos/:id/ciente` e `POST /comunicados/:id/leitura` marcam as
  notificações como lidas.
- **`AUTORIZACAO_SOLICITADA` vai aos Super Admins ativos** no momento do pedido.
- **Para onde cada uma aponta** (`linkRelativo`, nas rotas da §8):

  | Tipo | Link |
  |---|---|
  | `COMUNICADO_OBRIGATORIO`, `EVENTO_ALTERADO` | `/comunicados/:id` |
  | `EVENTO_CANCELADO` | `/agenda` |
  | `DISPENSA_REGISTRADA` | `/comunicados/:id/participantes` |
  | `CONFLITO_DETECTADO`, `CONFLITO_RESOLVIDO` | `/conflitos?conflito=:id` |
  | `AUTORIZACAO_SOLICITADA` | `/autorizacoes/:id` |
  | `AUTORIZACAO_APROVADA`, `AUTORIZACAO_RECUSADA` | `/comunicados/:id` |

- **`GET /notificacoes` é paginado** (§4), da mais nova para a mais antiga.
  `apenasNaoLidas` é `false` por padrão.
- **`PATCH /notificacoes/:id/lida` devolve a notificação.** Marcar de novo
  mantém a data da primeira leitura. Notificação de outra pessoa responde o
  mesmo `404 NOTIFICACAO_NAO_ENCONTRADA` de uma que não existe.
- **`POST /notificacoes/marcar-todas-lidas` responde `{ "marcadas": n }`.**

### 5.11 Dashboard e auditoria

| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| GET | `/dashboard` | autenticado | Payload varia por papel (contadores + listas curtas). Uma rota, resposta polimórfica. |
| GET | `/auditoria` | SA | Filtros: `acao`, `entidade`, `atorId`, `de`, `ate`. |

#### 5.11.1 O que a tabela da §5.11 não dizia

Decidido em 05/10/2026.

**`GET /dashboard`** devolve um de três formatos, e o campo `papel` diz qual.
As listas têm no máximo 5 itens. Cada número e cada lista usam o mesmo escopo
da rota correspondente: o painel nunca mostra mais do que a tela mostraria.

```jsonc
// ALUNO — a tela `inicio`
{
  "papel": "ALUNO",
  "notificacoesNaoLidas": 2,
  "comunicadosNaoLidos": 7,      // total, do mural inteiro
  "proximos": [ /* como GET /agenda/proximos */ ],
  "naoLidos": [ /* os mais recentes, como itens de GET /comunicados */ ]
}

// ADMIN e GREMIO — o `painel` da gestão
{
  "papel": "ADMIN",
  "notificacoesNaoLidas": 1,
  "conflitosPendentes": 1,       // os que envolvem comunicados do usuário
  "meusComunicados": {           // sempre os seis status, zerados se for o caso
    "RASCUNHO": 2, "AGUARDANDO_AUTORIZACAO": 0, "AUTORIZADO": 0,
    "REJEITADO": 0, "PUBLICADO": 4, "ARQUIVADO": 1
  },
  "ultimosComunicados": [ /* os do usuário, mais recentes primeiro */ ],
  "proximosEventos":    [ /* publicados do usuário cujo evento não terminou */ ]
}

// SUPER_ADMIN — o `painel` de administração
{
  "papel": "SUPER_ADMIN",
  "notificacoesNaoLidas": 3,
  "conflitosPendentes": 2,       // da escola inteira
  "autorizacoesPendentes": 3,
  "entregasPendentes": 12,       // credenciais a entregar em mãos
  "usuarios": { "SUPER_ADMIN": 1, "ADMIN": 4, "GREMIO": 2, "ALUNO": 612 },  // ativos
  "filaDeAutorizacoes": [ /* pendentes há mais tempo, como GET /autorizacoes */ ],
  "conflitosRecentes":  [ /* pendentes mais recentes, como GET /conflitos */ ],
  // Desde 24/11/2026, os mesmos três campos da gestão: o SA também publica (§7).
  "meusComunicados": { /* os seis status */ },
  "ultimosComunicados": [ ],
  "proximosEventos":    [ ]
}
```

**"Não lido", para o aluno, é o comunicado que está no mural dele e não tem
`lidoEm`.** A conta parte do mural, e não de `ItemAgenda`: comunicado que o
aluno nunca abriu só tem item se for obrigatório (§5.8.1).

**`LogAuditoria` é gravado nas escritas sensíveis, dentro da mesma transação
da escrita** — se ela falha, não há log; se o log falha, ela não acontece. São
estas:

| Entidade | Ações |
|---|---|
| `Usuario` | `LOGIN_FALHOU`, `USUARIO_CRIADO`, `USUARIO_ATUALIZADO`, `USUARIO_CREDENCIAIS_ALTERADAS`, `USUARIO_SENHA_RESETADA`, `USUARIO_STATUS_ALTERADO`, `USUARIO_EXCLUIDO` |
| `ImportacaoDeUsuarios` | `USUARIOS_IMPORTADOS` — um log por importação, com os totais |
| `Comunicado` | `COMUNICADO_PUBLICADO`, `COMUNICADO_EDITADO`, `COMUNICADO_DESPUBLICADO`, `COMUNICADO_ARQUIVADO`, `COMUNICADO_EXCLUIDO`, `PARTICIPANTES_EXPORTADOS` |
| `ItemAgenda` | `DISPENSA_REGISTRADA`, `DISPENSA_CANCELADA` |
| `Conflito` | `CONFLITO_REGISTRADO`, `CONFLITO_CONVIVENCIA_AUTORIZADA` |
| `SolicitacaoAutorizacao` | `AUTORIZACAO_SOLICITADA`, `AUTORIZACAO_CANCELADA`, `AUTORIZACAO_APROVADA`, `AUTORIZACAO_RECUSADA` |

**Ficam de fora, de propósito:** criar comunicado, editar rascunho, marcar e
desmarcar agenda, leitura, uploads, cursos, anos letivos e login bem-sucedido.

**`LOGIN_FALHOU`** (24/11/2026) é só a falha contra conta que existe, com
`atorId` nulo e `motivo` (`SENHA_INCORRETA` ou `CONTA_DESATIVADA`). Nunca a
senha tentada.

**`COMUNICADO_EDITADO` é só a edição de comunicado `PUBLICADO`** (24/11/2026):
mexe na agenda de alunos, então fica rastro de quem mudou o quê. O payload
traz, antes e depois, **só os campos que mudaram**; do corpo, só
`corpoAlterado: true`. Edição que não muda nada não gera log.

**A rotina de manutenção (§6.5) também registra:** `COMUNICADO_ARQUIVADO` com
`atorId` nulo e `motivo: "FIM_DA_EXIBICAO"` no `payloadDepois`.

**A única leitura auditada é `PARTICIPANTES_EXPORTADOS`** (24/11/2026, §5.9.1):
ela tira do sistema a lista nominal com as justificativas, e o log registra
quem a levou. O payload tem o formato, os filtros e o número de linhas.

- **O log guarda o estado relevante antes e depois**, em `payloadAntes` e
  `payloadDepois`. **Nunca** senha, hash, token ou o texto de uma justificativa
  de dispensa.
- **O e-mail original de uma conta excluída fica no log de `USUARIO_EXCLUIDO`.**
  A conta é anonimizada (§5.2); a auditoria, que só o Super Admin lê, é o único
  lugar onde ele sobrevive.
- **O IP vem da requisição**, sem passar pelos services.
- **`GET /auditoria` é paginado** (§4), do mais recente para o mais antigo.
  `acao` e `entidade` só aceitam os valores da tabela acima; `de`/`ate`
  recortam por `criadoEm`. Cada item traz `ator: { id, nome, papel }`.

---

## 6. Fluxos críticos

### 6.1 Máquina de estados do comunicado

```
                    ┌──────────────────────────────┐
                    ▼                              │
  [novo] ──> RASCUNHO ──(GR: solicitar)──> AGUARDANDO_AUTORIZACAO
                 │  ▲                              │
                 │  │                    ┌─────────┴─────────┐
                 │  │              (SA: aprovar)      (SA: recusar)
                 │  │                    │                   │
                 │  │                    ▼                   ▼
                 │  └──(qualquer PATCH)── AUTORIZADO      REJEITADO
                 │                        │                   │
        (AD: publicar)             (GR: publicar)      (GR: editar) ──> RASCUNHO
                 │                        │
                 └────────┬───────────────┘
                          ▼
                     PUBLICADO ──(despublicar)──> RASCUNHO
                          │
                    (arquivar / fim da exibição)
                          ▼
                     ARQUIVADO
```

Implementar como tabela de transições permitidas em um `ComunicadoStateService`. Qualquer transição fora do mapa → `409 TRANSICAO_INVALIDA`.

A seta "fim da exibição" é da rotina de manutenção (§6.5): de hora em hora, o
publicado cuja `fimExibicao` passou vira `ARQUIVADO`.

### 6.2 Publicação com detecção de conflito

```
POST /comunicados/:id/publicar
  │
  ├─ 1. valida transição de status e permissão do papel
  ├─ 2. resolve público-alvo (query de alunos pelos segmentos)
  ├─ 3. se inicioEvento != null → busca conflitos:
  │      comunicados PUBLICADO, deletadoEm IS NULL, id != :id,
  │      sobreposição de horário  AND  interseção de segmentos
  │
  ├─ 4a. nenhum conflito  → publica
  ├─ 4b. conflitos E confirmarConflitos não cobre todos
  │        → 409 CONFLITO_DE_AGENDA + detalhes de cada choque
  │           (o front mostra o modal de aviso)
  └─ 4c. conflitos E confirmarConflitos cobre todos os ids
           → TRANSAÇÃO:
               - status = PUBLICADO, publicadoEm = now()
               - se OBRIGATORIO: cria ItemAgenda para cada aluno do alcance
               - cria registro Conflito (A = mais antigo, B = este)
               - notifica CONFLITO_DETECTADO o autor de A
               - grava LogAuditoria
```

**Query de sobreposição (a regra em SQL):**

```sql
-- sobreposição de horário
a.inicio_evento < b.fim_evento AND b.inicio_evento < a.fim_evento

-- interseção de segmentos (existe par de segmentos compatível)
EXISTS (
  SELECT 1 FROM segmento_alvo sa
  JOIN segmento_alvo sb ON TRUE
  WHERE sa.comunicado_id = a.id AND sb.comunicado_id = b.id
    AND (sa.curso_id IS NULL OR sb.curso_id IS NULL OR sa.curso_id = sb.curso_id)
    AND (sa.serie    IS NULL OR sb.serie    IS NULL OR sa.serie    = sb.serie)
    AND (sa.turno    IS NULL OR sb.turno    IS NULL OR sa.turno    = sb.turno)
)
```

Resposta do `409`:

```jsonc
{
  "statusCode": 409,
  "codigo": "CONFLITO_DE_AGENDA",
  "mensagem": "1 comunicado já ocupa esse horário para parte do público.",
  "detalhes": {
    "conflitos": [{
      "comunicadoId": "uuid-a",
      "titulo": "Reunião de pais",
      "autor": { "id": "uuid", "nome": "Coordenação" },
      "inicioEvento": "2026-09-14T14:00:00-03:00",
      "fimEvento":    "2026-09-14T16:00:00-03:00",
      "minutosSobrepostos": 120,
      "alunosAfetados": 87,
      "segmentosEmComum": [{ "curso": "Todos", "serie": "TERCEIRO", "turno": "TARDE" }]
    }]
  }
}
```

Para publicar mesmo assim, o cliente repete a chamada com `{ "confirmarConflitos": ["uuid-a"] }`. Se surgir um conflito novo entre as duas chamadas, o `409` volta com os ids não cobertos — evita corrida.

### 6.3 Reavaliação de conflitos

Disparar `ConflitoService.reavaliar(comunicadoId)` após: `PATCH` de comunicado publicado, `DELETE`, `despublicar` e `arquivar`.

- Conflitos `PENDENTE` cujo par não se sobrepõe mais → `RESOLVIDO` + notificação `CONFLITO_RESOLVIDO` aos dois autores.
- Novas sobreposições criadas por uma edição → mesmo tratamento do 6.2 (o `PATCH` também pode retornar `409` e exigir `confirmarConflitos`).

### 6.4 Dispensa de comunicado obrigatório

```
Aluno em /comunicados/:id  →  clica "não vou participar"
  │
  ├─ front chama DELETE /comunicados/:id/agenda
  ├─ API responde 422 DISPENSA_NAO_PERMITIDA
  ├─ front abre modal de justificativa (textarea, mín. 10 caracteres)
  └─ POST /comunicados/:id/dispensa { justificativa }
        → ItemAgenda.status = DISPENSADO
        → notifica o autor (DISPENSA_REGISTRADA)
        → LogAuditoria
```

O front pode pular direto para o modal quando já souber que `nivel === 'OBRIGATORIO'`; o `422` existe como rede de segurança do servidor.

### 6.5 Rotina de manutenção

Decidida em 24/11/2026. Roda dentro da API, de hora em hora (a primeira
rodada, um minuto depois de subir), numa instância só — que é como o sistema
é implantado. `ROTINAS_HABILITADAS=false` a desliga. Cada passo é
independente: a falha de um vai para o log da aplicação e não impede os
outros.

| Passo | O que faz |
|---|---|
| Fim da exibição | `PUBLICADO` com `fimExibicao` no passado vira `ARQUIVADO` (§6.1). Os conflitos dele são resolvidos **sem notificar** — o evento já passou. Log `COMUNICADO_ARQUIVADO` com ator nulo. |
| Sessões | Apaga as expiradas. |
| Redefinição de senha | Apaga os tokens expirados. |
| Anexo órfão | Apaga o anexo sem comunicado criado há mais de `ANEXO_ORFAO_HORAS` (24): linha primeiro, arquivo depois (§5.5.1). |
| Retenção | Apaga notificação lida há mais de `RETENCAO_NOTIFICACAO_LIDA_DIAS` (180), não lida há mais de `RETENCAO_NOTIFICACAO_NAO_LIDA_DIAS` (365), e log de auditoria há mais de `RETENCAO_AUDITORIA_DIAS` (1825, cinco anos). |

Os prazos ficam no `.env` para a escola ajustar sem mexer em código; valor
ausente ou inválido cai no padrão.

---

## 7. Matriz de permissões

| Ação | SA | AD | GR | AL |
|---|:--:|:--:|:--:|:--:|
| Criar/editar/excluir contas | ✅ | ❌ | ❌ | ❌ |
| Importar alunos em lote | ✅ | ❌ | ❌ | ❌ |
| Gerenciar cursos | ✅ | ❌ | ❌ | ❌ |
| Criar comunicado | ✅ | ✅ | ✅ | ❌ |
| Publicar direto | ✅ | ✅ | ❌ | ❌ |
| Solicitar autorização | — | — | ✅ | ❌ |
| Aprovar/recusar autorização | ✅ | ❌ | ❌ | ❌ |
| Ver todos os comunicados | ✅ | ✅ | ✅ | só os seus |
| Editar comunicado de terceiro | ✅ | ❌ | ❌ | ❌ |
| Ver participantes de um comunicado | ✅ | só os seus | só os seus | ❌ |
| Autorizar convivência de conflito | ✅ | ❌ | ❌ | ❌ |
| Marcar/desmarcar agenda | ❌ | ❌ | ❌ | ✅ |
| Dispensar obrigatório | ❌ | ❌ | ❌ | ✅ |
| Ver auditoria | ✅ | ❌ | ❌ | ❌ |

---

## 8. Rotas do Next.js (App Router)

Manter a convenção já usada no projeto: route groups entre parênteses, CSS sempre em `.module.css`.

```
app/
├─ (auth)/
│  ├─ login/page.tsx
│  ├─ primeiro-acesso/page.tsx
│  └─ redefinir-senha/[token]/page.tsx
│
├─ (aluno)/
│  ├─ inicio/page.tsx                      # próximos itens + não lidos
│  ├─ comunicados/page.tsx                 # mural filtrado pelo segmento
│  ├─ comunicados/[id]/page.tsx            # detalhe + marcar/dispensar
│  └─ agenda/page.tsx                      # calendário mês/semana/lista
│
├─ (gestao)/                               # ADMIN + GREMIO
│  ├─ painel/page.tsx
│  ├─ comunicados/page.tsx
│  ├─ comunicados/novo/page.tsx
│  ├─ comunicados/[id]/page.tsx
│  ├─ comunicados/[id]/editar/page.tsx
│  ├─ comunicados/[id]/participantes/page.tsx
│  └─ conflitos/page.tsx                   # ← já em andamento
│
└─ (admin)/                                # SUPER_ADMIN
   ├─ painel/page.tsx
   ├─ usuarios/page.tsx
   ├─ usuarios/novo/page.tsx
   ├─ usuarios/importar/page.tsx
   ├─ usuarios/[id]/page.tsx
   ├─ cursos/page.tsx
   ├─ autorizacoes/page.tsx
   ├─ autorizacoes/[id]/page.tsx
   └─ auditoria/page.tsx
```

- Proteção de rota no `layout.tsx`, validando o papel com `/auth/eu` (decidido em 01/12/2026). Sem `middleware.ts`: o cookie de refresh só é enviado para `/api/v1/auth`, e o middleware nunca o veria. A barreira real é a API.
- **Renovar a sessão é uma coisa por vez, inclusive entre abas:** refresh token reusado revoga todas as sessões do usuário.
- `(gestao)` e `(admin)` compartilham componentes de composição de comunicado; extrair para `components/comunicado/`.
- O grêmio usa `(gestao)` com o botão de ação trocado: **"Solicitar autorização"** em vez de **"Publicar"**, e um badge de status na listagem.

---

## 9. Estrutura de módulos NestJS

```
src/
├─ auth/            # login, refresh, guards, decorators @Papeis @UsuarioAtual
├─ usuarios/        # CRUD, importação em lote, perfil de aluno
├─ cursos/
├─ comunicados/     # CRUD, publicação, state machine, segmentação
│  ├─ segmentacao.service.ts     # resolve público-alvo e interseções
│  └─ comunicado-state.service.ts
├─ conflitos/       # detecção, reavaliação, resolução
├─ autorizacoes/    # fluxo do grêmio
├─ agenda/          # itens, dispensas, fan-out, export ICS
├─ notificacoes/
├─ uploads/
├─ auditoria/       # interceptor + consulta
├─ dashboard/
├─ relatorios/      # participantes, exportação e métricas (§5.9)
├─ saude/           # GET /saude (§5.1.3)
├─ manutencao/      # rotina de hora em hora: fim da exibição, limpeza, retenção (§6.5)
└─ comum/           # filtros de exceção, pipes, paginação, prisma.service
```

---

## 10. Pontos em aberto — **todos decididos em 17/08/2026**

1. **Alunos com dois cursos ou turno misto?** **Não há.** Um curso, uma série e
   um turno por aluno por ano letivo. `PerfilAluno` continua 1:1 e não vira N:N.
2. **Ano letivo.** **Resolvido, com uma correção de rumo.** Em vez do
   `anoLetivo Int` solto em `PerfilAluno`, virou **histórico de matrícula**: uma
   linha por aluno por ano. É o que faz repetência funcionar — o mesmo aluno
   pode cursar o 1º ano em 2026 e de novo em 2027. O ano corrente é a tabela
   `AnoLetivo`, virada pela secretaria em `/anos-letivos`, não variável de
   ambiente. `Comunicado` também ganhou `anoLetivo`.
3. **E-mail transacional.** **Não há provedor, e não haverá.** A escola é uma
   ETEC e o e-mail é do Centro Paula Souza, em Microsoft 365 com SPF `-all`: o
   servidor da escola não pode enviar como `@cps.sp.gov.br`. A entrega é pela
   fila do Super Admin (`GET /usuarios/entregas-pendentes`), em mãos.
   Consequência decidida em 17/08/2026: **o login do aluno é a matrícula**, e
   o e-mail dele é opcional em toda parte — cadastro, importação e resposta da
   API. Nenhum fluxo do sistema depende de enviar mensagem.
4. **Notificações em tempo real.** **Polling**, `/notificacoes/contagem` a cada
   60s. SSE e WebSocket ficam fora do escopo.
5. **Granularidade do conflito.** **Só sobreposição de horário.** Conflito de
   local não será detectado.
6. **Retenção de justificativas.** **Sem prazo de expurgo.** Ficam armazenadas
   indefinidamente e são legíveis apenas pelo autor do comunicado e pelo Super
   Admin — ninguém mais, em nenhuma listagem.

---

## 11. Ordem sugerida de implementação

1. Prisma schema + migrations + seed (1 SA, 3 cursos, ~30 alunos fake)
2. `auth` completo (login, refresh, guards, troca de senha obrigatória)
3. `usuarios` + `cursos` + importação em lote
3b. `anos-letivos`, virada de ano e fila de entrega de credenciais (§5.2.1) —
    não tinha passo próprio; nasceu das decisões do §10, itens 2 e 3.
4. `comunicados` CRUD + `segmentacao.service` + `POST /segmentos/previa`
5. Publicação + fan-out de agenda (sem conflito ainda)
6. `agenda` do aluno + dispensas
6b. `uploads` (§5.5) — decidido em 17/08/2026 que entra logo depois da agenda e
    antes dos conflitos. Não tinha passo próprio nesta lista.
7. `conflitos` (detecção, dry-run, publicação forçada, reavaliação)
8. `autorizacoes` do grêmio
9. `notificacoes` + `auditoria` + `dashboard`
10. Relatórios de participantes e exportações

Cada etapa deve sair com testes e2e das rotas do módulo antes de seguir para a próxima.
