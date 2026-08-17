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

**Status:** decisão de produto em aberto.

O que já existe: geração do token, persistência apenas do hash SHA-256 em
`redefinicao_senha`, validade configurável, uso único, e a validação em
`POST /auth/senha/redefinir`.

O que não existe: a entrega. Hoje o token vai para o log da aplicação — serve
para desenvolvimento e **não serve para produção**.

As duas saídas que a §10 aponta estão descritas na conversa da tarefa 2. A
escolha depende de a escola emitir ou não e-mail institucional para os alunos.

**Enquanto não for decidido:** não publique. `POST /auth/senha/esqueci` responde
202 e não entrega nada a ninguém.

---

## 3. Rotas de gestão de sessão para o Super Admin

**Status:** capacidade pronta, rota inexistente.

`AuthService.revogarSessoesDe(usuarioId)` e `AuthService.contarSessoesAtivas(usuarioId)`
já existem e estão exportados pelo `AuthModule`.

Falta ligá-los em:

- `PATCH /usuarios/:id/credenciais` — a §5.2 promete "invalida sessões ativas".
- `POST /usuarios/:id/resetar-senha` — deve derrubar as sessões junto.
- `PATCH /usuarios/:id/status` com `ativo: false` — na prática o `JwtAuthGuard`
  já barra na hora, porque relê o usuário no banco a cada requisição; ainda
  assim convém revogar as sessões para o refresh não sobreviver.

**Quando entra.** Tarefa 3 (`usuarios`).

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
