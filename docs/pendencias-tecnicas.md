# Pendências técnicas

Coisas conscientemente adiadas ou ainda não decididas. Cada item diz **o que
falta**, **por que foi adiado** e **quando entra**. Atualize ao resolver.

Referência de seções: `docs/pidge-especificacao-api.md`.

---

## 1. `PolicyGuard` — terceiro guard da cascata (§4)

**Status:** implementado na tarefa 4, mas **como service, não como guard**.

`ComunicadoPolicyService` (`src/comunicados/`) faz a checagem de posse e escopo
por recurso que a §4 atribui ao `PolicyGuard`:

- `garantirPodeEditar` — Super Admin passa por cima; Admin e Grêmio só mexem no
  que é deles, senão `NAO_E_AUTOR`.
- `garantirPodeVer` — gestão vê tudo; aluno só vê `PUBLICADO`, dentro da janela
  de exibição e se estiver no público-alvo, senão `SEM_PERMISSAO`.

**Por que service e não guard.** Toda regra aqui depende do recurso já carregado.
Um guard teria de buscar o comunicado no banco só para decidir, e o service
buscaria de novo para trabalhar — duas idas ao banco por requisição, ou um
acoplamento em que o guard deposita o recurso na requisição e o service confia
nisso. É uma divergência de forma, não de efeito: a cascata da §4 continua
valendo, com o terceiro elo dentro do service.

**Se a forma de guard for exigida**, o desenho viável é um `@Recurso('comunicado')`
que o guard usa para carregar e anexar à requisição, com os services passando a
receber o recurso pronto em vez de buscá-lo. É refatoração, não reescrita.

`garantirPodePublicar` entrou na tarefa 5 e já responde `AGUARDANDO_AUTORIZACAO`
ao grêmio que tenta publicar sem aprovação — antes da checagem de transição, como
a tabela 4.1 exige.

Falta cobrir, quando as rotas existirem:

| Situação | Regra | Erro | Tarefa |
|---|---|---|---|
| `GET /comunicados/:id/participantes` | autor + SA apenas (§5.9) | `SEM_PERMISSAO` (403) | 10 |
| `GET /conflitos/:id` | envolvidos + SA (§5.7) | `SEM_PERMISSAO` (403) | 7 |
| `GET /autorizacoes/:id` | SA + GR autor (§5.6) | `SEM_PERMISSAO` (403) | 8 |

---

## 1b. Histórico: por que o PolicyGuard foi adiado até a tarefa 4

**Por que foi adiado.** A §4 descreve a cascata `JwtAuthGuard → RolesGuard →
PolicyGuard`. Os dois primeiros existem (`JwtAuthGuard` e `PapeisGuard`). O
terceiro faz "checagem de posse/escopo por recurso" — e na tarefa 2 não existe
recurso nenhum: as únicas rotas são as de `/auth`, que dizem respeito ao próprio
usuário logado. Um guard sem nada para checar seria pior que nenhum, porque
passaria a impressão de que a autorização por recurso já está coberta.

Na tarefa 2 não existia recurso nenhum: as únicas rotas eram as de `/auth`, que
dizem respeito ao próprio usuário logado. Um guard sem nada para checar seria
pior que nenhum, porque passaria a impressão de que a autorização por recurso já
estava coberta. A matriz da §7 já estava transcrita em
`apps/api/src/auth/permissoes.ts` desde então, e é a base sobre a qual a política
decide.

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

## 2b. Login por matrícula — **resolvido**

**Status:** decidido e implementado em 17/08/2026.

O e-mail do CPS está descartado por tempo indeterminado, e nenhum provedor de
envio será contratado. Como a escola também não tem caixa postal para dar ao
aluno, usar e-mail como login obrigaria a secretaria a inventar mil endereços
que ninguém lê. Então:

- **`Usuario.matricula`**, única e nula para quem não é aluno, é o login do
  aluno. Ela sobe de `PerfilAluno` porque identifica a **pessoa**, não a
  enturmação do ano — um índice único em `PerfilAluno.matricula` impediria a
  rematrícula na virada de ano, que é o mecanismo da repetência.
- **`Usuario.email` virou nulável.** Obrigatório só para gestão. O Postgres
  aceita vários `NULL` sob índice único.
- **`POST /auth/login` e `/auth/senha/esqueci` recebem `identificador`**, não
  `email`. Quem tem `@` é buscado por e-mail; o resto, por matrícula. São
  campos distintos de propósito: um `OR` entre os dois deixaria alguém
  descobrir matrícula alheia digitando-a no campo de e-mail.
- **A importação identifica aluno pela matrícula**, não pelo e-mail. E-mail já
  usado por outra matrícula é **erro de linha**, nunca troca silenciosa.
- Migration `20260817183000_login_por_matricula` copia os dados antes de dropar
  a coluna antiga, e só então cria o índice único.

Pendência menor: `PATCH /usuarios/:id/credenciais` só troca e-mail. Trocar a
matrícula de alguém — erro de digitação da secretaria — hoje exige banco.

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

O quarto contador **já está na §5.2** da especificação, junto da explicação de
por que ele existe. Nada pendente aqui.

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

## 6. Cobertura e2e de `TROCA_DE_SENHA_OBRIGATORIA` — **resolvido**

**Status:** pago em 01/10/2026, em `test/auth.e2e-spec.ts` (bloco "senha
provisória fora de /auth"): conta com `precisaTrocarSenha = true` leva
`403 TROCA_DE_SENHA_OBRIGATORIA` em `GET /cursos`, segue com `/auth/eu` e
`/auth/logout` liberadas, e trocar a senha destrava a rota. O helper
`criarUsuario` não precisou mudar — o suite de auth já tinha a conta pendente.
O texto abaixo fica como histórico.

Por decisão de projeto, `/auth/eu`, `/auth/logout` e `/auth/trocar-senha` são
liberadas para quem está com senha provisória. Enquanto só existiam rotas de
`/auth`, nenhuma rota disparava o 403 e o `TrocaDeSenhaGuard` só era exercitado
em `guards.spec.ts`.

Isso deixou de ser verdade na tarefa 3: hoje há dezenas de rotas protegidas. O
e2e continua faltando — conferido nos 5 suites em 21/09/2026, nenhum exercita o
403. **É a primeira dívida a pagar de quem pegar o projeto agora**, e é curta:
criar usuário com `precisaTrocarSenha = true`, logar, chamar `GET /cursos` e
esperar `403 TROCA_DE_SENHA_OBRIGATORIA`. `test/ambiente.ts` já tem o helper de
criação de conta — note que ele nasce com `precisaTrocarSenha: false` de
propósito, então esse caso precisa do valor explícito.

---

## 7. Códigos de erro fora da tabela 4.1 — **resolvido**

**Status:** os doze códigos foram aprovados e **incorporados à tabela 4.1** da
especificação em 17/08/2026.

`CODIGOS_ADICIONAIS` deixou de existir: há uma constante só,
`CODIGOS_DE_ERRO`, com os 24 códigos, e um arquivo só de exceções,
`erros-de-dominio.ts` (`erros-adicionais.ts` foi removido). O teste de
`erros-de-dominio.spec.ts` continua exigindo uma classe por código da tabela,
"sem sobra nem falta", agora sobre a lista inteira.

Quem precisar de um código novo: acrescente na §4.1 da especificação **e** em
`CODIGOS_DE_ERRO`, nessa ordem. O teste quebra se faltar a classe.

---

## 9. `OR: [{}]` no Prisma não casa com nada

**Status:** contornado, mas é uma armadilha que vai reaparecer.

Segmento de escola inteira é `(null, null, null)`, que na tradução para filtro
produz uma cláusula vazia. `OR: [{}]` faz o Prisma gerar condição que **não casa
com registro nenhum** — o oposto de "todos". Na prática isso zerava o caso mais
comum do sistema: comunicado para a escola inteira resolvia para zero aluno, e o
`POST /comunicados` respondia `SEGMENTO_VAZIO`.

`SegmentacaoService.filtroDeMatriculas` detecta a cláusula vazia e **remove o
`OR`** em vez de mandá-lo. Há teste unitário fixando esse comportamento.

Quem escrever consulta nova sobre segmentação — fan-out (tarefa 5, feito),
agenda do aluno (tarefa 6) e detecção de conflito (tarefa 7) — deve usar
`filtroDeMatriculas` ou `segmentosQueAlcancam` em vez de remontar o filtro à
mão, ou o bug volta.

---

## 10. Fan-out de agenda: as leituras que a §2.4 não fechava

**Status:** implementado na tarefa 5; os três pontos foram confirmados em
17/08/2026.

1. **"Obrigatórios ainda vigentes"** (§2.4, hook do aluno novo) é *janela de
   exibição não encerrada* (`fimExibicao >= agora`), não evento futuro. É o
   mesmo recorte que decide o que o aluno vê no mural, então ele nunca recebe na
   agenda algo que não consiga abrir.

2. **Transferência de turma refaz a agenda.** `PATCH /usuarios/:id` que troque
   curso, série ou turno chama `FanOutService.ressincronizarAluno`: o aluno
   perde os obrigatórios da turma antiga e ganha os da nova, restrito ao ano
   letivo daquela matrícula. Ano anterior é histórico e não se mexe.

3. **`despublicar` zera `publicadoEm`.** A §5.4 só diz "volta a `RASCUNHO`,
   limpa agendas". Manter a data faria um rascunho exibir data de publicação.

Continua devendo: a §6.2 manda gravar `LogAuditoria` na publicação e o módulo de
auditoria é da tarefa 9 — nenhuma escrita do sistema registra log ainda, então a
publicação também não registra.

---

## 8. Testes e2e rodam em série

`test/jest-e2e.json` fixa `maxWorkers: 1`. Os suites compartilham o mesmo banco
e a limpeza de um apagava a fixture do outro quando rodavam em paralelo. Se um
dia o tempo de e2e incomodar, a saída é um schema Postgres por worker, não
aumentar o paralelismo.

---

## 11. Tarefa 6 (agenda): os dois buracos da §5.8 — **resolvidos**

Levantados em 21/09/2026 ao planejar a tarefa 6 e decididos no mesmo dia. A
regra virou a **§5.8.1 da especificação**; aqui fica só o porquê.

1. **`GET /agenda/exportar.ics` — à mão, sem dependência.** A §5.8 pede o feed e
   não diz como gerar. O `VEVENT` desta rota tem seis campos e a RFC 5545 pede
   pouco mais que isso, então uma dependência nova não se paga. Cuidados que o
   formato cobra e o Jest não pega sozinho: **CRLF** em toda linha, datas em UTC
   no formato `YYYYMMDDTHHMMSSZ`, escape de `,` `;` e `\n` no `SUMMARY` e no
   `LOCATION`, e `UID` estável — se ele mudar a cada chamada, o calendário do
   aluno duplica os eventos em vez de atualizá-los.

2. **`POST /comunicados/:id/leitura` cria `ItemAgenda` com `automatico: false`,
   e `ItemAgenda` ganhou `marcadoEm`.** A rota grava `lidoEm`, que mora em
   `ItemAgenda`, mas a §2.3 mantém `INFORMATIVO` fora da agenda — e um
   `OPCIONAL` só entra "se o aluno marcar". Criar o item sem mais nada deixaria
   os dois casos indistinguíveis e poria na agenda coisas que o aluno apenas
   abriu. Com `marcadoEm`, a regra fica explícita no banco: **está na agenda sse
   `automatico = true` ou `marcadoEm != null`**.

   Migration `20260921174506_item_agenda_marcado_em`, aditiva e sem backfill —
   nada no sistema escrevia `automatico: false` ainda. A alternativa descartada
   era uma tabela separada de leitura: resolveria igual e custaria uma junção a
   mais em toda listagem de mural, que é a consulta mais quente do sistema.

   **Consequência para a tarefa 9:** o contador de não lidos do dashboard
   (§5.11) conta `ItemAgenda` com `lidoEm IS NULL`, e não só os que estão na
   agenda — senão informativo nunca entra na conta.

---

## 12. Tarefa 6 (agenda do aluno): o que foi decidido e o que ficou devendo

**Status:** implementada em 01/10/2026. As regras viraram a **§5.8.2 da
especificação**; aqui fica o porquê e o que sobrou.

### Decidido pelo dono do projeto, em 01/10/2026

1. **Código novo `NIVEL_INCOMPATIVEL` (422)** para `POST /agenda` em
   não-`OPCIONAL` e `POST /dispensa` em não-`OBRIGATORIO`. As alternativas eram
   esticar `DISPENSA_NAO_PERMITIDA` ou `SEM_PERMISSAO`, e as duas misturavam
   "nível errado" com outra coisa.
2. **`OPCIONAL` sem evento não entra na agenda**, pela §2.1. Mesmo código.
3. **`visao` não muda a consulta**; `GET /agenda` é sempre o envelope da §4.
   Fazer `visao` calcular "mês corrente" ou "semana corrente" no servidor
   obrigaria a decidir fuso e primeiro dia da semana — o front já sabe os dois e
   manda `de`/`ate`.
4. **`/agenda/proximos` usa `fimEvento >= agora`.**

### Decidido na implementação, sem estar na especificação

São leituras do que a §5.8 deixava implícito. Se alguma estiver errada, é troca
localizada no `AgendaService`.

5. **As cinco rotas de escrita passam por `garantirPodeVer`.** O handoff pedia
   isso para "marcar"; ficou igual para desmarcar, dispensar, cancelar dispensa
   e ler. Sem a checagem, um aluno descobriria o nível de comunicado de outra
   turma pela diferença entre o `422` e o `204`.
6. **`DELETE` idempotente, `204`.** A §5.8 chama o `POST /agenda` de idempotente
   e não diz nada do resto.
7. **Justificativa sem os espaços das pontas.** Dez espaços não são
   justificativa. O mínimo mora em `TAMANHO_MINIMO_DA_JUSTIFICATIVA`.
8. **Primeira leitura e primeira marcação prevalecem.**
9. **`UID` do `.ics` pelo id do comunicado**, não do item: `despublicar` apaga os
   itens e `publicar` recria com outro id, o que duplicaria o evento no
   calendário do aluno.
10. **Linhas do `.ics` dobradas em 75 octetos** (RFC 5545, §3.1), sem partir
    caractere acentuado. O item 11 não listava; título longo estourava o limite.
11. **Item que falta é criado como o fan-out criaria.** O fan-out pula conta
    desativada; se ela for reativada depois, o aluno abre um `OBRIGATORIO` sem
    ter `ItemAgenda`. `POST /dispensa` e `POST /leitura` criam o item com
    `automatico: true` nesse caso, para um obrigatório nunca ficar fora da
    agenda (§2.3). Em `INFORMATIVO` e `OPCIONAL` a leitura cria com
    `automatico: false`, como a §5.8.1 manda.
12. **`ComunicadoPolicyService` passou a ser provida pelo `SegmentacaoModule`.**
    `agenda` precisa dela e `comunicados` já importa `agenda`; é o mesmo ciclo
    que criou o `SegmentacaoModule`, resolvido do mesmo jeito.
13. **`GET /usuarios/:id/agenda` ganhou `marcadoEm`** e passou a usar a mesma
    seleção da agenda do aluno (`SELECAO_DO_ITEM`, em `src/agenda/tipos.ts`). É
    a convergência que o comentário de `agendaDe` pedia desde a tarefa 3.

### Ficou devendo

- **Notificação `DISPENSA_REGISTRADA` e `LogAuditoria` da dispensa (§6.4).** Os
  dois módulos são da tarefa 9, como o log da publicação (item 10). Quando
  existirem, `AgendaService.dispensar` é o ponto de entrada — e aí a escrita
  passa a envolver mais de uma tabela e precisa de `$transaction`.
- **`despublicar` apaga também os registros de leitura.** `FanOutService.limpar`
  remove todo `ItemAgenda` do comunicado, e `lidoEm` mora lá. Republicar zera o
  "lido" de todo mundo. Não é desta tarefa e ninguém decidiu se é o desejado.
- **Comunicado arquivado continua na agenda, em `/proximos` e no `.ics`.** A
  §5.4 manda `arquivar` manter o histórico da agenda, mas "encerrado
  antecipadamente" com evento futuro ainda aparece como próximo. Precisa de
  decisão.
- **`OPCIONAL` marcado cuja segmentação muda depois.** O fan-out só mexe em item
  automático, então o aluno que saiu do público continua com o item marcado na
  agenda — e não consegue mais abrir o comunicado nem desmarcar (`403`). Precisa
  de decisão: esconder da agenda, ou limpar a marcação na reedição.
- **O feed `.ics` exige `Authorization: Bearer`.** Serve para baixar o arquivo
  pelo front; não serve para *assinar* a agenda no Google Calendar ou no
  celular, que não mandam cabeçalho. Assinatura exigiria URL com token próprio —
  escopo novo, e coluna nova.
- **Datas da resposta saem em UTC (`...Z`)**, como em todas as rotas desde a
  tarefa 3, e não com o deslocamento de São Paulo que a §4 descreve. A agenda
  seguiu o padrão existente para não divergir sozinha; corrigir é uma mudança
  transversal, num interceptor de saída.
