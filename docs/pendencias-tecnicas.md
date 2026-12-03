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
| `GET /comunicados/:id/participantes` | autor + SA apenas (§5.9) | **feito na tarefa 10** com `garantirPodeEditar`, que responde `NAO_E_AUTOR` (403) — o mesmo código da edição, mais útil ao front que `SEM_PERMISSAO` | 10 |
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

**Status:** feito na tarefa 12, em `test/producao.e2e-spec.ts`. Abaixo, o histórico.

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

**Quitado na tarefa 9 (05/10/2026):** a publicação grava `COMUNICADO_PUBLICADO`
no `LogAuditoria`, na mesma transação. Ver item 17.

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

## 12. Hash de senha pelo `node:crypto` e migração para pnpm — **resolvido, com dois pontos a vigiar**

Feito em 05/10/2026. Vale para quem já tinha o repositório clonado: **apague
`node_modules` e rode `pnpm install` de novo**.

1. **O pacote `argon2` saiu; o hash é feito pelo `node:crypto`.** O Smart App
   Control do Windows 11 bloqueia o `.node` do pacote, que não é assinado
   (`ERR_DLOPEN_FAILED`), e sem ele não havia seed nem login na máquina de
   desenvolvimento. Desligar o Smart App Control não tem volta sem reinstalar o
   Windows, então a saída foi tirar a dependência. O algoritmo e os parâmetros
   são os mesmos (argon2id, m=65536, t=3, p=4) e o formato gravado continua
   sendo o PHC `$argon2id$v=19$…` — hash gerado pelo pacote antigo continua
   conferindo, e `hash-de-senha.spec.ts` prova isso com o vetor da implementação
   de referência. Tudo mora em `src/auth/hash-de-senha.ts`; o `SenhaService`, o
   seed e os e2e usam as mesmas duas funções.

   **A vigiar:**
   - **Node mínimo passou a ser 24.7** (`engines` nos dois `package.json`).
     `crypto.argon2` não existe antes disso. O ambiente de produção ainda não
     foi escolhido — quando for, precisa atender.
   - **A API `crypto.argon2` é nova (entrou no Node 24.7) e ainda não consta
     como estável na documentação do Node.** Não emite aviso em execução. Se a
     assinatura mudar numa versão futura, o ajuste é em `derivar()`, um lugar
     só.

2. **O repositório é pnpm, e só pnpm.** Havia `package-lock.json` (npm) e dois
   `pnpm-lock.yaml` (raiz e `apps/api`) versionados ao mesmo tempo. Ficou um
   único `pnpm-lock.yaml` na raiz, gerado com `pnpm import` a partir do
   `package-lock.json` — as versões são as mesmas que já passavam nos testes. O
   workspace é declarado em `pnpm-workspace.yaml`, que também libera os scripts
   de instalação do Prisma (o pnpm 10 bloqueia por padrão). O `postinstall` da
   raiz roda `prisma generate`, porque num workspace pnpm o client não é gerado
   sozinho.

   **A vigiar:** outros binários nativos sem assinatura continuam na árvore
   (`query_engine-windows.dll.node` do Prisma, `watcher.node`,
   `resolver.win32-x64-msvc.node`). Hoje todos carregam sob o Smart App Control
   — build, testes, seed e `pnpm dev` rodaram. Se um deles for bloqueado depois
   de uma atualização, o sintoma é o mesmo `ERR_DLOPEN_FAILED`.

Sem relação com o item, mas apareceu no caminho: o Prisma avisa que a chave
`prisma` do `package.json` some no Prisma 7 e pede um `prisma.config.ts`. Não
afeta o 6.x, que é onde o projeto está fixado.

---

## 13. Tarefa 6 (agenda): o que ficou devendo e o que foi decidido na hora

> **Atualização de 05/10/2026 (tarefa 9):** os pontos 1 e 6 abaixo foram
> quitados — a dispensa notifica e grava log, e o contador de não lidos parte
> do mural. Ver item 17. Os pontos 2 a 5 continuam valendo.

Feita em 05/10/2026. As três decisões de regra tomadas com o dono do projeto
(`visao`, `NIVEL_INCOMPATIVEL` e re-dispensa) estão na **§5.8.2 da
especificação**; aqui fica o que não é regra.

1. **A dispensa não notifica o autor nem grava `LogAuditoria`.** A §6.4 pede
   os dois. Os módulos `notificacoes` e `auditoria` são da tarefa 9 e hoje
   estão vazios — é a mesma dívida do `LogAuditoria` da publicação (item 10).
   **Quando entra:** tarefa 9. O ponto de gancho é `AgendaService.dispensar`;
   se a re-dispensa (troca de justificativa) notifica de novo é decisão a tomar
   lá.

2. **O fan-out passou a assumir a linha que o aluno já tinha.** Até a tarefa 6
   nada escrevia `automatico: false`, então o `skipDuplicates` do `createMany`
   só pulava item do próprio fan-out. Com `POST /leitura` e `POST /agenda`, um
   comunicado `OPCIONAL` ou `INFORMATIVO` que o aluno leu ou marcou e depois
   **virou `OBRIGATORIO`** era pulado: o aluno ficava com um obrigatório fora
   da agenda, ou com um que podia desmarcar sem dispensa. `FanOutService` agora
   promove essas linhas a `automatico: true` logo depois do `createMany`,
   preservando `lidoEm` e `marcadoEm`.

   **Efeito colateral aceito:** no caminho inverso (`OBRIGATORIO` →
   `OPCIONAL`/`INFORMATIVO`), o fan-out apaga os itens automáticos, como já
   fazia — e com eles vai o `lidoEm` de quem tinha lido. O aluno volta a
   constar como não leitor daquele comunicado.

3. **`ComunicadoPolicyService` mudou para o `SegmentacaoModule`.** As rotas do
   aluno precisam de `garantirPodeVer`, e `comunicados` já importa `agenda` por
   causa do fan-out. É o mesmo ciclo que fez o módulo de segmentação nascer.

4. **Aluno do público sem o item do fan-out.** Não devia acontecer, mas
   acontece com conta reativada depois da publicação: `filtroDeMatriculas`
   ignora conta inativa e não há gancho na reativação. `POST /dispensa` e
   `POST /leitura` criam o item como `automatico: true` nesse caso, em vez de
   falhar. **Em aberto:** `PATCH /usuarios/:id/status` reativando um aluno
   deveria chamar `replicarObrigatoriosVigentes`, como o cadastro faz. Não foi
   mexido porque é do módulo de usuários.

5. **`GET /agenda/proximos` e o `.ics` não olham o status do comunicado.** A
   §5.4 manda `arquivar` manter o histórico da agenda, então um evento futuro
   de comunicado arquivado continua aparecendo como próximo — e o aluno não
   consegue abri-lo, porque `GET /comunicados/:id` só mostra `PUBLICADO`.
   Seguiu-se a letra da especificação. **Precisa de decisão:** arquivar um
   comunicado com evento futuro cancela o evento para o aluno?

6. **O contador de não lidos da tarefa 9 não pode contar só `ItemAgenda`.** O
   item 11 diz que ele conta `ItemAgenda` com `lidoEm IS NULL`. Mas comunicado
   `INFORMATIVO` ou `OPCIONAL` que o aluno nunca abriu **não tem linha
   nenhuma** — ela só nasce na leitura. O contador precisa partir dos
   comunicados que alcançam o aluno (`segmentosQueAlcancam`) e subtrair os que
   têm `lidoEm`.

---

## 14. Uploads: o que fazer em produção para não perder arquivo — **em aberto, entra na implantação**

Feita a tarefa 6b em 05/10/2026. As regras das rotas estão na **§5.5.1 da
especificação**; aqui fica o que depende de existir um servidor de produção, e
que por isso **ainda não foi feito**.

### Por que isto existe

Um anexo são duas coisas em dois lugares: uma **linha na tabela `anexo`**, que
diz que o arquivo existe, e o **arquivo em si**, na pasta de `UPLOADS_DIR`. O
banco guarda só o registro. Se o servidor quebrar e o backup tiver sido só do
banco, os comunicados voltam com a lista de anexos — e nenhum abre.

> **Atualização de 01/12/2026 (tarefa 12):** volume, script único de backup,
> retenção local e restauração estão prontos e ensaiados. Faltam no servidor: o
> cron, a cópia fora da máquina e o teste em outra máquina. Ver
> `docs/implantacao.md`.

### O que já está pronto no código

- **A pasta fica fora do código**, em `UPLOADS_DIR` (`.env`). Atualizar ou
  reinstalar o sistema não passa por cima dela. Em desenvolvimento o padrão é
  `uploads/` na raiz do repositório, que está no `.gitignore`.
- **A ordem das escritas não deixa o banco apontar para o nada.** No envio, o
  arquivo é gravado antes da linha; na remoção, a linha sai antes do arquivo. Se
  algo falhar no meio, sobra um arquivo sem linha — nunca uma linha sem arquivo.
- **`pnpm uploads:conferir`** compara banco e pasta. Lista os anexos sem arquivo
  (grave: não abrem) e os arquivos sem anexo (só ocupam espaço). Só lê, não
  corrige nada, e sai com código 1 se houver anexo sem arquivo.

### O que fazer quando houver servidor — checklist

- [ ] **Apontar `UPLOADS_DIR` para um caminho absoluto fora do código**, por
      exemplo `/var/lib/pidge/uploads`. Se a API rodar em Docker, a pasta
      precisa ser um **volume**, como o Postgres já é no `docker-compose.yml` —
      sem isso, os arquivos somem a cada recriação do contêiner.
- [ ] **Um único script de backup para as duas coisas.** `pg_dump` do banco e
      cópia da pasta de uploads para o mesmo pacote datado. O que protege é os
      dois serem do **mesmo momento**: banco de hoje com pasta de ontem dá
      anexo sem arquivo. Fazer o dump primeiro e a cópia da pasta depois — um
      arquivo a mais é inofensivo, um a menos não.
- [ ] **Agendar o backup** (diário basta para o volume da escola) e definir por
      quanto tempo cada cópia é guardada.
- [ ] **Guardar a cópia fora da máquina.** Backup no mesmo disco queima junto
      com ele.
- [ ] **Testar a restauração uma vez**, em outra máquina: restaurar banco e
      pasta e rodar `pnpm uploads:conferir`. Backup que nunca foi restaurado
      não é backup.
- [ ] **Rodar `pnpm uploads:conferir` depois de qualquer restauração** e,
      idealmente, na própria rotina de backup — o código de saída 1 serve para
      disparar alerta.

Nada disso foi escrito agora porque depende de onde o sistema vai rodar, que
ainda não foi decidido (ver item 12).

### Limites conhecidos do disco local

- **Uma cópia da API só.** Com duas instâncias atrás de um balanceador, o
  arquivo gravado no disco de uma não existe na outra. Para uma escola isso não
  deve incomodar; se incomodar, a saída é um armazenamento compartilhado.
- **Trocar por S3 ou parecido** é escrever outra classe que implemente
  `ArmazenamentoDeArquivos` (quatro métodos) e mudar o `useExisting` do
  `UploadsModule`. Service, controller e testes não mudam. O serviço externo
  cuida da própria redundância e o checklist acima encolhe para o banco.

### Dívidas que a 6b deixou

1. **Upload órfão nunca é limpo.** Quem envia um arquivo e desiste do
   comunicado deixa linha e arquivo para sempre; o mesmo acontece com anexo
   tirado de um comunicado pelo `PATCH`. Limpar por idade exigiria saber quando
   o anexo foi criado, e `Anexo` não tem `criadoEm` — é **mudança de schema, a
   decidir**. Enquanto isso, o órfão só sai por `DELETE /uploads/:id`.
2. **Excluir um comunicado não apaga os arquivos dele.** A exclusão é soft
   delete (§5.4), então a linha do anexo continua e o arquivo também. É
   coerente com manter o histórico; fica registrado para ninguém estranhar o
   disco crescer.
3. **Não há antivírus.** A conferência de tipo impede que um executável entre
   como imagem, mas não inspeciona um PDF malicioso. Só gestão envia arquivo, o
   que limita o risco.
4. **O limite de 10 anexos por comunicado e os 5 MB não são configuráveis** —
   são constantes no código (`MAXIMO_DE_ANEXOS` e `TAMANHO_MAXIMO_DO_ANEXO`).

---

## 15. Tarefa 7 (conflitos): o que ficou devendo

> **Atualização de 05/10/2026 (tarefa 9):** os pontos 1, 2 e 3 abaixo foram
> quitados — as duas notificações, a rota `ciente` e o log. Ver item 17. Os
> pontos 4 a 7 continuam valendo.

Feita em 05/10/2026. As decisões de regra estão na **§5.7.1 da especificação**;
aqui fica o que foi adiado e o que precisa de decisão.

1. **Nenhuma notificação de conflito é enviada.** A §6.2 manda notificar
   `CONFLITO_DETECTADO` ao autor de A, e a §6.3, `CONFLITO_RESOLVIDO` aos dois
   autores. O módulo de notificações é da tarefa 9. **Quando entra:** tarefa 9;
   os ganchos são `ConflitoService.registrar` e `ConflitoService.reavaliar`,
   que já rodam dentro da transação de quem publica ou edita.

2. **`POST /conflitos/:id/ciente` não existe.** Decidido não criar uma rota sem
   efeito. Entra com as notificações, na tarefa 9.

3. **Nenhum `LogAuditoria`.** A publicação forçada (§6.2, passo 4c) e a
   autorização de convivência são as duas escritas mais sensíveis do módulo, e
   nenhuma registra log — mesma dívida da publicação e da dispensa (itens 10 e
   13). **Quando entra:** tarefa 9.

4. **Os dois comunicados sobrepostos do seed não têm `Conflito` registrado.** O
   seed os grava direto no banco, já `PUBLICADO`, sem passar pela publicação.
   A detecção os enxerga — `POST /comunicados/verificar-conflitos` no horário
   deles devolve os dois —, mas `GET /conflitos` vem vazio numa base recém
   semeada. Se o front precisar de um conflito pronto para desenhar a tela, o
   seed pode criar a linha; não foi feito porque ninguém pediu.

5. **`CONVIVENCIA_AUTORIZADA` nunca sai desse status.** Foi a decisão: a
   autorização vale enquanto houver o que autorizar e não é rebaixada. O efeito
   é que um par autorizado que deixou de se sobrepor continua aparecendo como
   autorizado na lista. `minutosSobrepostos` vem zero nesse caso, e é assim que
   o front distingue.

6. **"Fim da exibição" não arquiva nem resolve nada sozinho.** A máquina de
   estados da §6.1 prevê `PUBLICADO → ARQUIVADO` por "fim da exibição", mas
   não há rotina que faça isso: comunicado vencido continua `PUBLICADO` e os
   conflitos dele continuam `PENDENTE`. Como o evento precisa caber na janela
   de exibição, isso só afeta eventos que já passaram — não bloqueia
   publicação nova. **Precisa de decisão:** haverá uma rotina agendada?

7. **A detecção e a publicação não são atômicas entre si.** A detecção roda
   antes da transação; dois gestores publicando no mesmo segundo, um sobre o
   outro, podem os dois passar sem conflito registrado. A §6.2 trata a corrida
   entre "ver o aviso" e "confirmar", que está coberta; esta é mais estreita e
   foi aceita pelo volume da escola. A saída, se um dia incomodar, é um
   `advisory lock` do Postgres em volta da publicação.

---

## 16. Tarefa 8 (autorizações): o que ficou devendo

> **Atualização de 05/10/2026 (tarefa 9):** os pontos 1 e 2 abaixo foram
> quitados — as três notificações e o log; a decisão avisa quem solicitou e o
> autor. Ver item 17. Os pontos 3 a 5 continuam valendo.

Feita em 05/10/2026. As decisões de regra estão na **§5.6.1 da especificação**.

1. **Nenhuma notificação é enviada.** A §5.6 manda notificar todos os Super
   Admins quando o grêmio solicita (`AUTORIZACAO_SOLICITADA`) e o grêmio quando
   o Super Admin decide (`AUTORIZACAO_APROVADA` / `AUTORIZACAO_RECUSADA`).
   **Quando entra:** tarefa 9. Os ganchos são `AutorizacoesService.solicitar` e
   `revisar`, que já rodam em transação. **A decidir lá:** com a regra de que
   qualquer membro do grêmio solicita, a decisão é avisada a quem solicitou, ao
   autor do comunicado, ou aos dois? A §5.10 diz "autor (GR)".

2. **Nenhum `LogAuditoria`** em solicitar, cancelar, aprovar e recusar. Mesma
   dívida das outras escritas (itens 10, 13 e 15).

3. **A máquina de estados mudou de comportamento em um ponto.** Editar um
   comunicado `REJEITADO` agora o devolve para `RASCUNHO`; antes ele continuava
   `REJEITADO`. O teste unitário antigo afirmava o contrário e foi corrigido.
   O motivo: a §6.1 desenha a seta "(GR: editar) → RASCUNHO", e sem ela um
   comunicado recusado nunca poderia ser reenviado — só se solicita a partir
   de `RASCUNHO`, e nada mais o tirava de `REJEITADO`.

4. **Cancelamento não tem data.** `SolicitacaoAutorizacao` só tem
   `solicitadoEm` e `revisadoEm`, e este é do Super Admin. Uma solicitação
   `CANCELADA` fica com `revisadoEm` nulo: sabe-se que foi cancelada, não
   quando. Resolver pede coluna nova; não foi pedido.

5. **O Super Admin aprova mesmo havendo conflito.** O detalhe mostra os
   conflitos, mas aprovar não os confirma: quem responde ao `409` é o grêmio,
   na hora de publicar, com `confirmarConflitos`. É o desenho da §5.6 ("não
   publica automaticamente"). Fica registrado porque o revisor pode achar que
   aprovar resolve o conflito.

---

## 17. Tarefa 9 (notificações, auditoria e dashboard): o que quitou e o que ficou

Feita em 05/10/2026. As regras estão nas **§5.10.1 e §5.11.1 da especificação**.

### O que ela quitou das tarefas anteriores

| Dívida | De onde vinha | Onde está agora |
|---|---|---|
| `LogAuditoria` da publicação | item 10 | `ComunicadosService.publicar` |
| Notificação e log da dispensa | item 13 | `AgendaService.dispensar` |
| Contador de não lidos | item 13 | `ComunicadosService.naoLidos` |
| `CONFLITO_DETECTADO` e `CONFLITO_RESOLVIDO` | item 15 | `ConflitoService.registrar` e `reavaliar` |
| `POST /conflitos/:id/ciente` | item 15 | `ConflitoService.marcarCiente` |
| Log da publicação forçada e da convivência | item 15 | `ConflitoService` |
| Notificações e log das autorizações | item 16 | `AutorizacoesService` |

### O que ficou

1. **`Notificacao` não sabe de que entidade fala.** O model só tem
   `linkRelativo`. `POST /conflitos/:id/ciente` acha a notificação comparando o
   link (`/conflitos?conflito=:id`), montado em um lugar só
   (`LINKS`, em `src/notificacoes/tipos.ts`). Funciona, mas é frágil: **mudar
   o formato desse link faz o `ciente` parar de achar as notificações
   antigas**. A saída limpa é uma coluna `entidadeId` em `Notificacao` —
   mudança de schema, não pedida.

2. **`COMUNICADO_OBRIGATORIO` só sai na publicação.** Três casos em que o aluno
   ganha o item na agenda **sem** notificação: matrícula depois da publicação
   (o hook da §2.4), edição que amplia o público de um obrigatório já
   publicado, e edição que transforma um opcional publicado em obrigatório. A
   §5.10 diz "publicação de obrigatório", e foi seguida à letra. **Precisa de
   decisão** se esses casos devem avisar.

3. **Editar comunicado publicado não vai para o log.** Ficou fora do conjunto
   escolhido ("escritas sensíveis"). Mas mudar o horário ou o público de algo
   já publicado mexe na agenda de alunos — é candidato a entrar. Acrescentar
   é uma ação nova em `src/auditoria/acoes.ts` e uma chamada em
   `ComunicadosService.atualizar`.

4. **O log da importação fica fora de transação.** A importação são várias
   transações, uma por lote; o log `USUARIOS_IMPORTADOS` é gravado no fim, com
   os totais. Se o processo cair no meio, contas criadas ficam sem log. As
   contas criadas por importação também **não** geram `USUARIO_CRIADO`
   individual — seria um log por aluno da escola.

5. **Nada expira.** Notificações lidas e logs de auditoria ficam para sempre.
   Para a escala da escola não incomoda por anos, mas não há política de
   retenção definida — a §10, item 6, só fala das justificativas.

6. **O painel do Super Admin não mostra os comunicados dele.** O formato
   aprovado tem fila de autorizações e conflitos, mas não `meusComunicados` —
   e a matriz da §7 deixa o Super Admin criar e publicar. Se ele usar isso no
   dia a dia, vai sentir falta.

7. **Os textos das notificações estão no código**, em português, junto de cada
   gatilho. Não há tabela de mensagens nem tradução. Mudar um texto é editar
   o service que o dispara.

8. **Login e logout não são auditados.** `Sessao` já guarda IP e navegador de
   cada login ativo, mas isso some quando a sessão expira.

### Para os testes

Os e2e passaram a escrever em tabelas que sobrevivem à exclusão do usuário de
teste: notificações mandadas a contas do seed (todo Super Admin recebe
`AUTORIZACAO_SOLICITADA`) e logs que ficariam com `atorId` nulo.
`limparDadosDeTeste`, em `test/ambiente.ts`, apaga as duas coisas — as
notificações pelo título do comunicado, que nos testes sempre começa com
"E2E ". **Comunicado de teste que não comece com "E2E " deixa lixo na caixa de
entrada do Super Admin do seed.**

---

## 18. Tarefa 11 (regras pendentes): o que quitou e o que ficou

Feita em 24/11/2026, com cada decisão tomada com o dono do projeto. As regras
estão nas §5.2.2, §5.8.3, §5.10.1, §5.11.1 e §6.5 da especificação.

### O que ela quitou

| Pendência | De onde vinha |
|---|---|
| Trocar matrícula e tirar e-mail de aluno pela API | item 2b e `HANDOFF` §6 |
| Reativação que não repunha a agenda | item 13, ponto 4 |
| Evento de comunicado arquivado na agenda, mas inacessível | item 13, ponto 5 |
| Transferência apagando histórico (dispensa e justificativa) de evento já encerrado | encontrado em 24/11/2026 |
| Troca de nível apagando `lidoEm` (o "efeito colateral aceito") | item 13, ponto 2 |
| Upload órfão nunca limpo | item 14, dívida 1 |
| "Fim da exibição" sem rotina | item 15, ponto 6 |
| Notificação achada pelo texto do link | item 17, ponto 1 |
| `COMUNICADO_OBRIGATORIO` só na publicação | item 17, ponto 2 |
| Edição de publicado fora do log | item 17, ponto 3 |
| Nada expirava | item 17, ponto 5 |
| Painel do SA sem os comunicados dele | item 17, ponto 6 |

### O que ficou, e por quê

1. **A rotina supõe uma instância só da API.** Duas instâncias rodariam o
   arquivamento em dobro. Ele é idempotente (confere o status dentro da
   transação), mas o log de manutenção sairia duplicado. É a mesma premissa
   do disco local dos anexos (item 14).
2. **`eventoCancelado` usa `atualizadoEm` do comunicado arquivado** como a
   hora do arquivamento. Vale porque arquivado não pode ser editado; se um
   dia puder, a regra precisa de uma coluna `arquivadoEm`.
3. **Despublicar e excluir continuam apagando os itens** (`FanOutService.limpar`),
   como manda a §5.4 — inclusive os com dispensa. A regra de "nunca apagar
   interação" foi decidida para transferência, edição e troca de nível. Se a
   escola quiser guardar a justificativa também de quem teve o comunicado
   despublicado, é estender `retirar` para esses dois caminhos.
4. **Os comunicados do seed são de setembro a novembro de 2026.** Numa base
   recém-semeada a rotina os arquiva em uma hora, e o mural do aluno fica
   vazio. **Resolvido na tarefa 13**: as datas são relativas a hoje.

---

## 19. Tarefa 12 (produção): o que ficou

1. **`LOGIN_FALHOU` grava no banco só quando a conta existe**, o que acrescenta
   um pouco de tempo de resposta e, em tese, denuncia a existência da conta. O
   hash descartável do login existe para evitar isso. É ruído perto do custo do
   argon2, e o limite de tentativas dificulta medir; fica registrado.
2. **O limite de tentativas vive em memória**: zera quando a API reinicia e supõe
   uma instância.
3. **Os pacotes de backup não são cifrados** e contêm dados pessoais de alunos.
4. **`GET /saude` não tem limite de requisições** e faz um `SELECT 1` a cada uma.

---

## 20. Tarefa 13 (contrato): o que ficou

1. **Data de entrada sem fuso é aceita** e lida no fuso do servidor
   (`2026-09-14T13:00:00`). Em produção, UTC. O front manda sempre com `Z`;
   recusar as outras é decisão a tomar.
2. **Resposta de refresh perdida no caminho derruba o usuário.** O token antigo já
   foi revogado, e a tentativa seguinte com ele revoga tudo. Uma tolerância de
   alguns segundos resolveria; é mudança de regra de segurança, a decidir.
3. **`@nestjs/swagger` está no 11**, junto do Nest 11. O 12 exige Nest 12.
