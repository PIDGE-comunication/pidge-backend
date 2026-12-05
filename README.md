# PIDGE — Plataforma Integrada de Divulgação e Gestão Escolar

> **Repositório da API (backend).** O frontend está em
> [`pidge-frontend`](https://github.com/PIDGE-comunication/pidge-frontend).

| | |
|---|---|
| 🌐 **Aplicação online** | **https://pidge-ecru.vercel.app** |
| 💻 **Repositório da API** | https://github.com/PIDGE-comunication/pidge-backend |
| 🖥️ **Repositório do frontend** | https://github.com/PIDGE-comunication/pidge-frontend |
| 📰 **Página de apresentação** | https://pidge-comunication.github.io/landing-page/ |

---

## Sumário

1. [Nome do projeto](#1-nome-do-projeto)
2. [Integrantes](#2-integrantes)
3. [Descrição do projeto](#3-descrição-do-projeto)
4. [Objetivos](#4-objetivos)
5. [Metodologia](#5-metodologia)
6. [Tecnologias utilizadas](#6-tecnologias-utilizadas)
7. [Aplicação online e ambiente de implementação](#7-aplicação-online-e-ambiente-de-implementação)
8. [Funcionalidades](#8-funcionalidades)
9. [Para desenvolvedores](#9-para-desenvolvedores)

---

## 1. Nome do projeto

**PIDGE — Plataforma Integrada de Divulgação e Gestão Escolar**

Sistema web de comunicados e agenda escolar desenvolvido para a **Etec Bento
Quirino** no Projeto Integrador.

## 2. Integrantes

| Nome completo | RM |
|---|---|
| Jônatas Gandra | 20240015 |
| Arthur Dombroski | 20240008 |

## 3. Descrição do projeto

A Etec Bento Quirino oferece ensino médio integrado ao técnico, com vários
cursos, séries e turnos. Cada comunicado da escola diz respeito a uma parte
diferente dela: um simulado só para o 3º ano da tarde, uma reunião só para um
curso, um aviso para a escola inteira. Nesse cenário, levantamos as seguintes
necessidades:

- **Direcionar cada comunicado** apenas ao público que ele afeta, sem que todos
  os alunos recebam tudo.
- **Saber quem foi atingido:** quem leu, quem vai participar e quem justificou
  a ausência num evento obrigatório.
- **Evitar choques de agenda:** dois eventos marcados no mesmo horário para a
  mesma turma.
- **Dar voz ao grêmio estudantil com responsabilidade:** o grêmio pode divulgar,
  mas a publicação passa pela aprovação da gestão.
- **Funcionar sem e-mail para o aluno.** A escola não tem caixa postal para dar
  aos alunos, e o e-mail institucional não pode ser usado para envio
  automático. Por isso o aluno entra com o **RM**, e as senhas são entregues em
  mãos pela secretaria.

O **PIDGE** atende a essas necessidades. A gestão publica comunicados para
segmentos da escola (curso × série × turno). Cada aluno vê só o que é dele num
mural, e os eventos entram numa **agenda pessoal**. O sistema detecta conflitos
de horário, controla a aprovação das publicações do grêmio e gera relatórios de
participação. Não há cadastro público: todas as contas são criadas pela
secretaria.

### Papéis

| Papel | Quem é | O que faz |
|---|---|---|
| **Super Admin** | Secretaria / direção | Contas, cursos, ano letivo, aprovação do grêmio, auditoria |
| **Admin** | Coordenação / professores | Cria e publica comunicados diretamente |
| **Grêmio** | Grêmio estudantil | Cria comunicados; publica após aprovação do Super Admin |
| **Aluno** | Estudante | Lê o mural, monta a agenda, confirma ou justifica ausência |

## 4. Objetivos

**Objetivo geral:** centralizar a comunicação da escola com os alunos numa
plataforma única, direcionada e rastreável.

**Objetivos específicos e resultados esperados:**

- Fazer cada comunicado chegar **só ao público certo**, segmentado por curso,
  série e turno.
- Transformar avisos com data em **itens de agenda** do aluno. Eventos
  obrigatórios entram sozinhos, e a ausência exige justificativa.
- **Prevenir conflitos de horário** antes da publicação, mostrando quantos
  alunos seriam afetados.
- Dar à gestão **dados de participação**: quem leu, confirmou ou dispensou,
  com exportação em CSV e XLSX.
- Garantir **governança**: aprovação das publicações do grêmio e registro de
  auditoria das ações sensíveis.
- Ser **viável para a realidade da escola**: sem depender de e-mail, com login
  por RM, importação de alunos em lote e virada de ano letivo.
- Ser **seguro e confiável para uso real**: senhas com Argon2id, limite de
  tentativas de login, HTTPS, backup diário e testes automatizados.

## 5. Metodologia

O desenvolvimento seguiu etapas incrementais. Cada etapa só começava depois de
a anterior estar testada.

| Período | Etapa | O que foi feito |
|---|---|---|
| mai–jun/2026 | **Levantamento e protótipo** | Identificação das necessidades da escola e protótipo navegável das telas, com dados simulados, para validar a ideia. |
| ago–set/2026 | **Identidade visual** | Logotipo, paleta laranja e estética de jornal. Landing page publicada no GitHub Pages. |
| ago/2026 | **Especificação** | Documento de domínio e API ([`docs/pidge-especificacao-api.md`](docs/pidge-especificacao-api.md)): papéis, regras de negócio, modelo de dados, rotas e matriz de permissões. Os pontos em aberto foram decididos com o responsável pelo projeto e registrados com data. |
| ago–nov/2026 | **Backend em 11 etapas** | Banco e seed → autenticação → usuários e cursos → ano letivo → comunicados e segmentação → publicação → agenda → anexos → conflitos → aprovação do grêmio → notificações, auditoria e painel → relatórios → regras para o uso real. |
| dez/2026 | **Produção e contrato** | Segurança (limite de tentativas, cabeçalhos, validação do ambiente), Docker, HTTPS, backup, e o contrato OpenAPI gerado do código. |
| dez/2026 | **Frontend** | Todas as telas, construídas sobre os tipos gerados do contrato da API. |
| dez/2026 | **Implantação** | Ensaio completo numa instalação zerada (03/12/2026) e publicação. |

**Práticas adotadas:**

- **Especificação como fonte da verdade.** Regra de negócio que não estivesse
  documentada era levada ao responsável pelo projeto, e não inventada.
- **Git e GitHub:** uma branch por tarefa, entrega via *pull request*.
- **Testes automatizados a cada etapa:** 586 testes unitários e testes
  end-to-end (e2e) de todas as rotas, contra um banco real.
- **Documentação viva:** [`HANDOFF.md`](HANDOFF.md) registra o estado do
  projeto e as armadilhas conhecidas, para que qualquer integrante continue de
  onde o outro parou. [`docs/pendencias-tecnicas.md`](docs/pendencias-tecnicas.md)
  registra as decisões adiadas.
- **Desenvolvimento assistido por IA com regras explícitas** (ver
  [6.3](#63-inteligência-artificial)).

## 6. Tecnologias utilizadas

### 6.1 Visão geral

| Camada | Tecnologia |
|---|---|
| Linguagem | **TypeScript** (modo `strict`) no backend e no frontend |
| API | **NestJS 11** sobre **Node.js 24** |
| Banco de dados | **PostgreSQL 16** |
| ORM e migrações | **Prisma 6** |
| Frontend | **Next.js 16** (App Router) + **React 19**, CSS Modules e Tailwind CSS 4 |
| Contrato | OpenAPI 3 gerado do código (`@nestjs/swagger`) e tipos do front gerados dele |
| Testes | Jest + Supertest (API), Vitest (frontend) |
| Infraestrutura | Docker, Docker Compose e Caddy 2 (proxy reverso com HTTPS automático) |
| Versionamento | Git + GitHub (organização `PIDGE-comunication`) |

### 6.2 Banco de dados

O banco é **PostgreSQL 16**, um banco relacional. Escolhemos o PostgreSQL pela
integridade referencial, pelas transações e pelo SQL expressivo: a detecção de
conflitos cruza intervalos de horário e segmentos diretamente no banco. O
acesso é feito pelo **Prisma ORM**, que gera um cliente tipado em TypeScript.
O esquema evolui por **migrações versionadas**
([`apps/api/prisma/migrations`](apps/api/prisma/migrations)).

**Principais tabelas:**

| Tabela | Guarda |
|---|---|
| `usuario` | Contas dos quatro papéis. Login por e-mail (gestão) ou RM (aluno). |
| `perfil_aluno` | Histórico de matrícula: curso, série e turno do aluno em cada ano letivo. |
| `ano_letivo`, `curso` | Ano corrente e cursos técnicos da escola. |
| `comunicado` | Título, texto, nível de obrigatoriedade, janelas de exibição e de evento, status. |
| `segmento_alvo` | Público de cada comunicado: (curso, série, turno), em que vazio significa "todos". |
| `item_agenda` | Agenda de cada aluno: confirmado ou dispensado, com a justificativa. |
| `conflito` | Pares de eventos que se sobrepõem para o mesmo público. |
| `solicitacao_autorizacao` | Pedidos do grêmio e a decisão do Super Admin. |
| `anexo` | Metadados dos arquivos enviados. Os arquivos ficam em disco. |
| `notificacao` | Avisos dentro do sistema. |
| `log_auditoria` | Quem fez o quê e quando, nas ações sensíveis. |
| `sessao`, `redefinicao_senha`, `entrega_pendente` | Sessões de login, tokens de redefinição e fila de senhas a entregar em mãos. |

**Decisões de modelagem:**

- Datas sempre gravadas em **UTC** e exibidas no fuso da escola.
- Toda escrita que envolve mais de uma tabela roda em **transação**.
- Senhas guardadas só como hash **Argon2id**.
- **Retenção configurável:** notificações e logs antigos são apagados por uma
  rotina horária.
- **Backup diário** do banco junto com os anexos, com soma de verificação.

### 6.3 Inteligência Artificial

| Ferramenta | Como foi usada |
|---|---|
| **Claude Code** (Anthropic) | Assistente de programação usado na implementação do backend e do frontend, na escrita de testes, na revisão de código e na documentação. |
| **Codex** (OpenAI) | Agente de programação usado como apoio no desenvolvimento, seguindo as mesmas regras e a mesma especificação. A especificação foi escrita para ser lida pelos dois agentes. |

O uso de IA seguiu regras escritas no repositório
([`CLAUDE.md`](CLAUDE.md)), lidas em toda sessão:

- **Não inventar regra de negócio.** Se a especificação não cobre um caso, a
  IA para e pergunta.
- Não alterar o esquema do banco nem instalar dependências sem justificar.
- **Rodar os testes e o build antes de declarar uma tarefa pronta**, e
  reportar a saída real.
- Seguir as convenções de nomes e de idioma do projeto.

A especificação e o `HANDOFF.md` foram escritos para serem lidos tanto por
pessoas quanto por agentes de IA, e toda entrega passou por *pull request* no
GitHub.

**A aplicação em si não usa IA em execução.** Nenhum dado de aluno é enviado
a serviços de IA.

## 7. Aplicação online e ambiente de implementação

### 7.1 Acesso

| | |
|---|---|
| **Link** | **https://pidge-ecru.vercel.app** |
| **Verificação de saúde** | `https://pidge-ecru.vercel.app/api/v1/saude` → `{"status":"OK","banco":true}` |

**Contas para avaliação:** as credenciais de cada papel (Super Admin, Admin,
Grêmio e Aluno) foram **enviadas junto com a entrega da atividade** e não ficam
neste README. O repositório é público, e uma senha publicada aqui daria acesso
ao sistema a qualquer pessoa.

> ⏳ **Primeiro acesso pode demorar cerca de 1 minuto.** A API e o banco estão
> em planos gratuitos, que hibernam quando ficam sem uso. Depois que acordam,
> as respostas são imediatas.

Para rodar localmente, use as contas do seed
([seção 9](#contas-do-seed-só-desenvolvimento)).

### 7.2 Plataforma de hospedagem (deploy)

| Parte | Serviço | Plano |
|---|---|---|
| Frontend (interface web) | **Vercel** | Hobby (gratuito) |
| API (backend) | **Render**, Web Service com Docker | Free |
| Banco de dados | **Neon**, PostgreSQL gerenciado (AWS `us-east-1`) | Free |

O deploy é contínuo: cada merge na branch `main` do GitHub publica sozinho, na
Vercel (frontend) e no Render (API). No plano gratuito o Render não roda
comando antes do deploy, então as migrações do banco são aplicadas à parte,
antes do merge que as traz.

O passo a passo está em [`docs/implantacao-render.md`](docs/implantacao-render.md),
seção "Plano gratuito". O da VPS, em [`docs/implantacao.md`](docs/implantacao.md).

### 7.3 Tecnologias e linguagens da implementação

- **TypeScript** — API (NestJS) e frontend (Next.js/React)
- **SQL / PostgreSQL** — banco de dados e consultas de conflito
- **CSS** (CSS Modules + Tailwind CSS) — interface
- **Shell script** — partida do contêiner, backup e restauração
- **Dockerfile / YAML** — imagem da API, `render.yaml` e Docker Compose

### 7.4 Ambiente de execução e infraestrutura

```mermaid
flowchart LR
    U[Navegador] -->|HTTPS| V[Vercel<br/>Frontend Next.js]
    V -->|/api/* repassado| R[Render<br/>API NestJS em Docker<br/>Node.js 24]
    R -->|SSL| N[(Neon<br/>PostgreSQL)]
    R --> F[(Anexos em disco)]
```

- **Frontend:** Next.js na infraestrutura da Vercel. As chamadas a `/api` são
  repassadas pela própria Vercel para a API no Render, então o navegador só
  fala com um endereço e o cookie de sessão (HttpOnly, Secure, SameSite) fica
  restrito ao site.
- **API:** contêiner **Docker** (`node:24-bookworm-slim`, Node.js 24) no
  Render, numa instância só, com verificação de saúde em `/api/v1/saude`. A
  mesma API roda a rotina de manutenção de hora em hora (fim da exibição dos
  comunicados, limpeza e retenção).
- **Banco:** PostgreSQL no Neon, com conexão cifrada (SSL). A estrutura é
  versionada pelas migrações do Prisma.
- **Anexos:** gravados no disco do contêiner da API. No plano gratuito do
  Render esse disco **não é persistente**: um novo deploy ou reinício apaga os
  arquivos (o registro no banco fica). Para uso contínuo, o Render pago com
  disco persistente resolve, sem mudar código.
- **Alternativa:** o projeto também sobe inteiro numa VPS com Docker Compose e
  Caddy (HTTPS automático), com backup diário de banco e anexos.

### 7.5 Serviços externos e integrações

- **Vercel, Render e Neon:** hospedagem do frontend, da API e do banco, nos
  planos gratuitos.
- **GitHub:** código-fonte, deploy automático a cada merge na `main` e página
  de apresentação (GitHub Pages).
- **Google Fonts:** a fonte Playfair Display é baixada no *build* e servida
  pela própria aplicação, sem depender do Google em tempo de execução.

A aplicação **não depende de serviços pagos nem de APIs de terceiros**: sem
provedor de e-mail, sem SMS e sem serviço de IA.

## 8. Funcionalidades

**Acesso**
- Login por e-mail (gestão) ou RM (aluno).
- Troca de senha obrigatória no primeiro acesso.
- "Esqueci a senha": o pedido vai para uma fila da secretaria, que entrega a
  senha nova em mãos.
- Limite de tentativas de login.

**Comunicados**
- Criar, editar, publicar, despublicar e arquivar.
- Texto em Markdown, com anexos.
- Público por curso × série × turno, com prévia de quantos alunos serão
  atingidos.
- Três níveis de obrigatoriedade:
  - **Informativo:** só leitura.
  - **Opcional:** o aluno adiciona à agenda se quiser.
  - **Obrigatório:** entra automaticamente na agenda do público.
- Janela de exibição no mural separada da data do evento. O comunicado é
  arquivado sozinho quando a exibição termina.

**Conflitos de agenda**
- Aviso antes de publicar um evento que coincide com outro para o mesmo
  público, com os minutos sobrepostos e os alunos afetados.
- Publicação forçada mediante confirmação.
- Reavaliação automática ao editar ou cancelar.
- O Super Admin pode autorizar a convivência entre os dois eventos.

**Grêmio**
- Pedido de autorização e fila de aprovação ou recusa (com motivo) para o
  Super Admin.

**Aluno**
- Início com os próximos eventos e os comunicados não lidos.
- Mural filtrado pela turma.
- Agenda em visão de mês, semana ou lista, com exportação `.ics` (Google
  Agenda, celular).
- Dispensa de evento obrigatório com justificativa, que pode ser desfeita.

**Relatórios**
- Participantes de cada comunicado (leu, confirmou ou dispensou, com as
  justificativas).
- Métricas de engajamento.
- Exportação em CSV e XLSX.

**Notificações**
- Avisos internos atualizados a cada 60 segundos: conflito, dispensa, decisão
  de autorização, evento alterado ou cancelado.

**Administração**
- Contas de usuário e importação de alunos em lote por planilha.
- Fila de senhas a entregar.
- Cursos e anos letivos, com virada de ano e histórico de matrícula.
- Troca de turma, que refaz a agenda do aluno.
- Auditoria das ações sensíveis.
- Painel com indicadores diferente para cada papel.

---

## 9. Para desenvolvedores

| | |
|---|---|
| API | NestJS 11 + TypeScript (`strict`) |
| ORM | Prisma 6 (fixado no 6.x) |
| Banco | PostgreSQL 16 |
| Testes | Jest (unit) + Supertest (e2e) |
| Node | >= 24.7 (o hash de senha usa `crypto.argon2`) |
| Pacotes | pnpm 10 (`corepack enable` resolve) |

### Por onde começar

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

### Subir do zero

```bash
cp .env.example .env          # preencha, principalmente JWT_SECRET
pnpm install                    # na raiz: é workspace pnpm; já roda o prisma generate
docker compose up -d            # Postgres 16 na 5432
pnpm exec prisma migrate deploy # aplica as migrations
pnpm exec prisma db seed        # popula (idempotente)
pnpm dev                        # http://localhost:3333/api/v1
```

Para usar pelo navegador, suba também o
[`pidge-frontend`](https://github.com/PIDGE-comunication/pidge-frontend)
(`pnpm dev`, em http://localhost:3000).

Tudo roda **da raiz**, nunca de `apps/api` — o `package.json` da raiz é quem
aponta o schema e o seed, e os scripts dele delegam para a API. O repositório é
**só pnpm**: não rode `npm install`, ele recria um `package-lock.json` que não
deve voltar.

### Verificar

```bash
pnpm build                    # sem warning
pnpm test                     # 586 unitários
pnpm test:e2e                 # e2e, exigem o Postgres no ar
```

Os e2e rodam em série (`maxWorkers: 1`) porque compartilham o banco.

### Produção

Dois caminhos:

- **VPS** com Docker Compose e Caddy. O passo a passo, com backup e
  restauração, está em [`docs/implantacao.md`](docs/implantacao.md).
- **Render** (API e Postgres, pelo `render.yaml`) com o frontend na **Vercel**:
  [`docs/implantacao-render.md`](docs/implantacao-render.md).

### Anexos

Os arquivos enviados em `POST /uploads` são gravados na pasta de `UPLOADS_DIR`
(padrão: `uploads/` na raiz, fora do git). O banco guarda só o registro.

```bash
pnpm uploads:conferir         # compara banco e pasta; só lê
```

**Em produção, essa pasta precisa de backup junto com o banco.** O que fazer,
passo a passo, está em
[`docs/pendencias-tecnicas.md`](docs/pendencias-tecnicas.md), item 14.

### Contas do seed (só desenvolvimento)

> ⚠️ O seed **nunca** roda em produção: as senhas abaixo são públicas.

O login vai no campo `identificador`: **e-mail** para a gestão, **matrícula
(RM, 8 dígitos)** para o aluno — a escola é uma ETEC e não tem caixa postal
para dar ao aluno.

| Papel | Identificador | Senha |
|---|---|---|
| `SUPER_ADMIN` | `super.admin@pidge.local` | `Pidge@2026` |
| `ADMIN` | `admin@pidge.local` | `Pidge@2026` |
| `GREMIO` | `gremio@pidge.local` | `Pidge@2026` |
| `ALUNO` (30) | `20260001` … `20260030` | `Aluno@2026` |

### Estrutura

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
   ├─ saude/        # GET /saude, usado pelo Docker e pelo monitoramento
   └─ comum/        # prisma, erros de domínio, paginação, relógio
docs/
```

### Trabalhando em mais de uma pessoa

`git pull` antes de começar, uma branch por tarefa
(`tarefa-6-agenda-do-aluno`), e **atualize o `HANDOFF.md` ao terminar** — é por
ele que a próxima pessoa descobre onde você parou.
