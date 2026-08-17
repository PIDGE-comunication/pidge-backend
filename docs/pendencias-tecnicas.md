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

## 2. Entrega do token de redefinição de senha (§10, item 3)

**Status:** decidido — **e-mail transacional**. Implementar junto com a tarefa 3.

**Decisão.** A escola emite e-mail institucional para **todos**, alunos
inclusive. Isso descarta a alternativa da fila do Super Admin que a §10 sugeria:
ela existia para o caso de os alunos não terem e-mail, que não é o caso aqui.
`POST /auth/senha/esqueci` envia o link de redefinição por e-mail.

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
2. Cliente de envio — provedor transacional (Resend, SendGrid, SES) ou o SMTP da
   própria escola.
3. Template do e-mail, com o link apontando para
   `/(auth)/redefinir-senha/[token]`, rota que a §8 já prevê no front.
4. Tratamento de falha de envio. O 202 não pode virar mentira quando o provedor
   estiver fora do ar: registrar o erro e permitir reenvio.
5. Configuração de domínio remetente com SPF e DKIM, senão o e-mail cai em spam.
   Depende de quem administra o DNS da escola.

**Ainda não definido:** qual provedor ou SMTP usar. É a única entrada que falta
para implementar.

**Enquanto não estiver pronto:** não publique. Hoje o token vai para o log da
aplicação, o que significa que quem lê o log assume qualquer conta.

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

**Status:** evitada de propósito.

`PerfilAluno` passou a ter uma linha por ano letivo. Falta definir como o sistema
decide qual é o ano corrente: ano do calendário, configuração, ou uma tabela de
período letivo com data de início e fim.

Onde isso já apareceu: `GET /auth/eu` devolve **a matrícula de maior `anoLetivo`**
do aluno, em vez de "a do ano corrente", justamente para não inventar a regra.

**Quando decide.** Antes da tarefa 4 (`segmentacao.service`), que é onde a
resposta muda o resultado das consultas de público-alvo.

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

**Decisão necessária:** aprovar, renomear ou incorporar à tabela 4.1 da
especificação. São o contrato de erro com o frontend, então quanto antes melhor.

---

## 8. Testes e2e rodam em série

`test/jest-e2e.json` fixa `maxWorkers: 1`. Os suites compartilham o mesmo banco
e a limpeza de um apagava a fixture do outro quando rodavam em paralelo. Se um
dia o tempo de e2e incomodar, a saída é um schema Postgres por worker, não
aumentar o paralelismo.
