# Pendências técnicas

Coisas conscientemente adiadas ou ainda não decididas. Cada item diz **o que
falta**, **por que foi adiado** e **quando entra**. Atualize ao resolver.

Referência de seções: `docs/pidge-especificacao-api.md`.

---

## 1. `PolicyGuard` — terceiro guard da cascata (§4)

**Status:** não implementado. Adiado na tarefa 2.

**Por que foi adiado.** A §4 descreve a cascata `JwtAuthGuard → RolesGuard →
PolicyGuard`. Os dois primeiros existem (`JwtAuthGuard` e `PapeisGuard`). O
terceiro faz "checagem de posse/escopo por recurso" — e na tarefa 2 não existe
recurso nenhum: as únicas rotas são as de `/auth`, que dizem respeito ao próprio
usuário logado. Um guard sem nada para checar seria pior que nenhum, porque
passaria a impressão de que a autorização por recurso já está coberta.

**O que ele precisa fazer.** Decidir, para um recurso já carregado, se o usuário
pode agir sobre ele. Os casos que a especificação exige:

| Situação | Regra | Erro |
|---|---|---|
| `PATCH`/`DELETE` de comunicado por AD ou GR que não é o autor | só o autor; SA passa por cima | `NAO_E_AUTOR` (403) |
| `GET /comunicados/:id/participantes` | autor + SA apenas — a lista nominal de quem dispensou é o dado mais sensível do sistema (§5.9) | `SEM_PERMISSAO` (403) |
| GR chamando `/comunicados/:id/publicar` sem `AUTORIZADO` | precisa da aprovação do SA | `AGUARDANDO_AUTORIZACAO` (403) |
| Aluno abrindo `GET /comunicados/:id` fora do seu segmento | só publicado e dentro do público-alvo (§5.4) | `SEM_PERMISSAO` (403) |
| `GET /conflitos/:id` | envolvidos + SA (§5.7) | `SEM_PERMISSAO` (403) |

Note que a matriz da §7 já está transcrita em `apps/api/src/auth/permissoes.ts`,
com os escopos `'todos' | 'proprios' | 'nenhum'` — é a base sobre a qual o
`PolicyGuard` decide.

**Onde plugar.** Em `apps/api/src/app.module.ts`, na lista de `APP_GUARD`,
**depois** do `PapeisGuard`. O guard precisa carregar o recurso pelo `:id` da
rota, então provavelmente é um guard por módulo (não global) ou um global que
consulta um decorator do tipo `@Recurso('comunicado')`.

**Quando entra.** Tarefa 4 (`comunicados`), que é quando nasce o primeiro
recurso com dono. Não deixe passar da tarefa 5.

---

## 2. Entrega de credenciais (§10, item 3)

**Status:** e-mail bloqueado por dependência institucional. A fila do Super Admin
é o caminho viável.

**Por quê.** A escola é uma ETEC e o e-mail institucional é do Centro Paula
Souza, não dela. Consulta de DNS feita em 2026-08-17:

```
cps.sp.gov.br         MX → cps-sp-gov-br.mail.protection.outlook.com
aluno.cps.sp.gov.br   MX → aluno-cps-sp-gov-br.mail.protection.outlook.com
ambos:                TXT  v=spf1 include:spf.protection.outlook.com -all
```

Três consequências:

1. É Microsoft 365 (Exchange Online), administrado pela TI central do CPS. A
   escola não tem console do tenant.
2. O SPF termina em `-all`, que é hard fail. Um servidor que não seja o da
   Microsoft enviando como `@cps.sp.gov.br` é **rejeitado**, não apenas marcado
   como spam. SMTP próprio na escola está fora de questão.
3. O caminho legítimo depende da TI do CPS: registro de aplicativo no Entra ID
   com permissão `Mail.Send` via Microsoft Graph (moderno e suportado), SMTP AUTH
   numa caixa de serviço (a Microsoft está descontinuando), ou um conector de
   relay autorizando o IP do servidor da escola.

**Não faça:** usar a credencial da caixa de um professor para enviar. Quebra na
primeira troca de senha, provavelmente viola a política de uso do CPS e coloca
credencial de pessoa física em arquivo de configuração.

**O que já existe.** Geração do token (384 bits aleatórios), persistência apenas
do SHA-256 em `redefinicao_senha`, validade configurável por
`REDEFINICAO_SENHA_EXPIRACAO_MINUTOS`, uso único, e a validação completa em
`POST /auth/senha/redefinir`. O token em claro nunca toca o banco.

**O que falta.**

1. ~~Um entregador injetável~~ — **feito na tarefa 3.** A interface
   `EntregadorDeCredenciais` (`src/comum/entrega/`) cobre tanto o token de
   redefinição quanto a senha provisória de `POST /usuarios`,
   `/resetar-senha` e da importação em lote. A única implementação hoje é
   `EntregadorPorLog`. Trocar para e-mail é trocar o `useClass` do
   `EntregaModule`; nenhum service que injeta o token muda.
2. ~~Um entregador por fila~~, ~~a rota de listagem~~ e ~~`esqueci` alimentando a
   fila~~ — **feitos.** `EntregadorPorFila` grava em `entrega_pendente` apenas de
   quem é a pendência e de que tipo; **nenhuma senha nem token em texto no
   banco**. `GET /usuarios/entregas-pendentes` lista, e
   `POST /usuarios/:id/resetar-senha` fecha as pendências da pessoa ao gerar a
   credencial nova que o SA lê na tela. Há também
   `POST /usuarios/entregas-pendentes/:id/concluir` para quem resolveu por fora.
   Pedidos repetidos de "esqueci minha senha" não duplicam a linha.

   `POST /usuarios` **não** gera pendência: ali o SA já recebe a senha na
   resposta. Quem gera é a importação em lote, onde ele não vê senha nenhuma.

**Se um dia o CPS liberar o envio:** entra um `EntregadorPorMicrosoftGraph` e
troca-se o `useClass` do `EntregaModule`. Fica pendente então o template do
e-mail, com link para `/(auth)/redefinir-senha/[token]` (rota que a §8 já prevê),
e o tratamento de falha de envio — o 202 não pode virar mentira quando o provedor
está fora do ar.

**Enquanto a fila não existir:** não publique. Hoje a credencial vai para o log
da aplicação, o que significa que quem lê o log assume qualquer conta.

---

## 3. Rotas de gestão de sessão para o Super Admin

**Status:** resolvido na tarefa 3.

`AuthService.revogarSessoesDe(usuarioId)` está ligado em
`PATCH /usuarios/:id/credenciais` (que devolve `sessoesEncerradas`),
`POST /usuarios/:id/resetar-senha`, `PATCH /usuarios/:id/status` com
`ativo: false` e `DELETE /usuarios/:id`.

Não existe rota de SA para *listar* sessões de terceiros, e a especificação não
prevê nenhuma. Se você quiser essa tela, é escopo novo.

---

## 4. Regra de "ano letivo corrente"

**Status:** resolvido. Tabela `ano_letivo` e módulo `anos-letivos` implementados.

Nem ano do calendário nem variável de ambiente: o ano corrente vira registro no
banco, editável no painel. O motivo é operacional — a aplicação roda no servidor
da escola e quem vira o ano em janeiro é a secretaria, não alguém com acesso de
sysadmin para editar `.env` e reiniciar a API.

**Como ficou.** `ano_letivo` guarda ano, início, fim e `corrente`. Leitura aberta
a qualquer autenticado (`GET /anos-letivos`, `GET /anos-letivos/corrente`),
escrita restrita ao SA, e a virada em
`POST /anos-letivos/:ano/tornar-corrente`. Quem consome é
`AnosLetivosService.anoCorrente()`.

**Invariante frágil.** "Exatamente um corrente" é garantido pelo
`AnosLetivosService`, em transação, **não pelo banco**: o Postgres precisaria de
um índice único parcial (`WHERE corrente = true`), que o Prisma não sabe
declarar, e escrevê-lo à mão na migration causaria drift a cada `migrate dev`.
Consequência: este service é o único escritor autorizado da coluna `corrente`.
Se um dia outro caminho gravar ali, o invariante cai sem aviso.

**Ainda em aberto:** `GET /auth/eu` continua devolvendo a matrícula de **maior
`anoLetivo`** do aluno, não a do ano corrente. É de propósito — é dado de
exibição, e acoplar o login ao ano corrente criaria uma falha em cascata se
ninguém tiver configurado o ano. A `segmentacao.service` (tarefa 4) é que deve
usar `anoCorrente()`.

---

## 4b. Virada de ano letivo: criar as matrículas do ano seguinte

**Status:** resolvido pela importação.

O modelo de histórico de matrícula suporta repetência — verificado contra o
banco: o mesmo aluno com `(2026, PRIMEIRO)`, `(2027, PRIMEIRO)` e
`(2028, SEGUNDO)`, matrícula única, e duas matrículas no mesmo ano recusadas por
constraint. O que **não** existe é rota para criar as matrículas do ano seguinte:

- `POST /usuarios/importar` é orientado a pessoa: e-mail já existente conta como
  `ignorado`. Reimportar a escola em 2027 não criaria matrícula nenhuma.
- `PATCH /usuarios/:id` altera a matrícula **mais recente** em vez de criar uma
  nova; usar isso na virada apagaria o histórico do ano anterior.

E a repetência é o que impede automatizar: não se pode somar 1 na série de todo
mundo, porque parte dos alunos fica onde está. A decisão de quem sobe e quem
repete vem da escola, aluno a aluno — ou seja, de uma planilha.

**Como ficou.** A importação reconhece "usuário existe, mas não tem matrícula
naquele `anoLetivo`" e cria a matrícula. Mesmo arquivo, mesma tela, mesmo botão
que a §5.2 chama de "é como a escola inteira entra no sistema". Cada linha cai em
um de quatro destinos:

| Destino | Quando |
|---|---|
| `criados` | e-mail não existe → conta nova, com senha provisória |
| `matriculados` | conta existe, é de aluno, e não tem matrícula naquele ano |
| `ignorados` | conta existe e já tem matrícula no ano, ou a conta não é de aluno |
| `erros` | linha malformada, curso inexistente, matrícula em uso por outro |

**Isso muda o formato de resposta documentado na §5.2**, que só prevê
`{ criados, ignorados, erros }`. Precisa ser refletido na especificação.

**Regra que vale registrar:** quem decide se pode matricular é o papel da
**conta**, não o da linha da planilha. Uma planilha marcando `ALUNO` no e-mail de
um gestor é ignorada, não matricula o gestor. A importação nunca troca o papel de
conta existente.

---

## 5. Política de senha

**Status:** decidido — mínimo de 8 caracteres, sem outra exigência.

A especificação não define política. O valor está isolado em
`TAMANHO_MINIMO_DA_SENHA`, em `apps/api/src/auth/dto/trocar-senha.dto.ts`.

---

## 6. Cobertura e2e de `TROCA_DE_SENHA_OBRIGATORIA`

**Status:** coberto só em teste unitário.

Por decisão de projeto, `/auth/eu`, `/auth/logout` e `/auth/trocar-senha` são
liberadas para quem está com senha provisória. Como todas as demais rotas de
`/auth` são públicas, hoje **nenhuma rota existente dispara o 403** — o
`TrocaDeSenhaGuard` só é exercitado em `guards.spec.ts`.

Assim que a tarefa 3 criar a primeira rota protegida de verdade, acrescente um
e2e que confirme o 403 para usuário com `precisaTrocarSenha = true`.

---

## 7. Códigos de erro fora da tabela 4.1

**Status:** implementados como proposta, **pendentes de aprovação**.

A tabela 4.1 não cobre nada do CRUD das §5.2 e §5.3 — não há como responder
"curso com alunos vinculados → 409", que a própria §5.3 exige, nem "e-mail já
cadastrado", nem "id não existe". Estes códigos foram criados em
`CODIGOS_ADICIONAIS` (`src/comum/erros/codigos-de-erro.ts`), separados da
tabela original para ela continuar auditável:

| Código | HTTP | Quando |
|---|---|---|
| `USUARIO_NAO_ENCONTRADO` | 404 | id inexistente ou já excluído |
| `CURSO_NAO_ENCONTRADO` | 404 | id de curso inexistente |
| `EMAIL_EM_USO` | 409 | outro usuário ativo já usa o e-mail |
| `MATRICULA_EM_USO` | 409 | matrícula repetida no mesmo ano letivo |
| `CURSO_DUPLICADO` | 409 | nome ou sigla repetidos; `detalhes.campo` diz qual |
| `CURSO_COM_ALUNOS` | 409 | `DELETE /cursos/:id` com matrículas vinculadas |
| `PLANILHA_INVALIDA` | 422 | arquivo de importação ilegível ou em formato não aceito |
| `ANO_LETIVO_NAO_ENCONTRADO` | 404 | ano letivo não cadastrado |
| `ANO_LETIVO_DUPLICADO` | 409 | ano letivo já cadastrado |
| `ANO_LETIVO_NAO_CONFIGURADO` | 409 | nenhum ano marcado como corrente |

Nota: `POST /anos-letivos` com janela invertida reusa `JANELA_INVALIDA`, que **é**
da tabela 4.1 — não foi preciso código novo para esse caso.

**Decisão necessária:** aprovar, renomear ou incorporar à tabela 4.1 da
especificação. São o contrato de erro com o frontend, então quanto antes melhor.

---

## 8. Testes e2e rodam em série

`test/jest-e2e.json` fixa `maxWorkers: 1`. Os suites compartilham o mesmo banco
e a limpeza de um apagava a fixture do outro quando rodavam em paralelo. Se um
dia o tempo de e2e incomodar, a saída é um schema Postgres por worker, não
aumentar o paralelismo.
