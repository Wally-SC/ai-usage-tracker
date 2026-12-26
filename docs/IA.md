# Uso de IA no desenvolvimento

> **Como eu trabalhei:** escrevi a especificação do sistema, travei as decisões de arquitetura antes de qualquer
> código e configurei o repositório para restringir a IA a esses limites. A partir daí usei **Claude Code** e
> **Antigravity / Gemini** como ferramenta para resolver problemas concretos — implementar uma camada, cobrir um
> caso de teste, caçar uma divergência entre código e especificação. Cada entrega passou por verificação executada
> (`go test`, `ng test`, `curl`, container de pé, navegador aberto), e as decisões de contrato e de desenho são
> minhas. Este registro é factual: nenhum tempo ou métrica foi estimado.

## Sumário

1. [Como eu dirigi a IA](#1-como-eu-dirigi-a-ia)
2. [A especificação que eu escrevi](#2-a-especificação-que-eu-escrevi)
3. [Onde a IA foi aplicada, problema a problema](#3-onde-a-ia-foi-aplicada-problema-a-problema)
4. [O que eu verifiquei pessoalmente](#4-o-que-eu-verifiquei-pessoalmente)
5. [Problemas encontrados na revisão e como foram corrigidos](#5-problemas-encontrados-na-revisão-e-como-foram-corrigidos)
6. [Sugestões que eu modifiquei ou descartei](#6-sugestões-que-eu-modifiquei-ou-descartei)
7. [Conformidade com a especificação](#7-conformidade-com-a-especificação)
8. [Limites que eu observei na ferramenta](#8-limites-que-eu-observei-na-ferramenta)
9. [Aprendizados](#9-aprendizados)

---

## 1. Como eu dirigi a IA

Antes da primeira linha de código, configurei o repositório para a IA operar dentro de regras minhas, em vez de
gerar livremente. Esses arquivos estão versionados e podem ser lidos no repositório:

| Artefato | Regra que eu impus |
|---|---|
| `CLAUDE.md` | Consultar a documentação atual antes de usar `aws-sdk-go-v2` ou Angular, nunca gerar essas APIs de memória; **explicar a decisão antes de implementar**, porque eu seria arguido sobre o código; preferir menos código bem escrito a mais código esperto; nada entra sem `go test ./...` e `go vet ./...` passando; configuração sempre por variável de ambiente; validação que acumula **todos** os erros |
| `.claude/skills/go-api-layers` | Handler fino, interface do repositório declarada no service (quem consome define o contrato), erros sentinela, testes table-driven sem framework de mock |
| `.claude/skills/ddb-localstack` | Só `Query`, nunca `Scan`; `ScanIndexForward=false`; `next_token` opaco; idempotência com `attribute_not_exists`; `/health` consultando o banco de verdade |
| `.claude/skills/angular-estados` | Standalone, signals, estado como tipo explícito, service tipado, 404 tratado como estado vazio e não como erro |
| `.claude/agents/revisor.md` | Agente de revisão que confere o repositório contra os critérios do case e lista só problemas reais |
| `.claude/hooks/gofmt.sh` | Formata todo `.go` editado, para formatação não virar discussão |
| MCPs | **Context7** (documentação do `aws-sdk-go-v2`), **angular-cli** (guia do Angular) e **dynamodb** |

A regra "explique a decisão antes de implementar" é a mais importante delas: ela existe para eu aprovar ou recusar
a modelagem **antes** de existir código para defender na entrevista.

---

## 2. A especificação que eu escrevi

Eu não pedi "faça um sistema de consumo de IA". Escrevi uma especificação fechada, com contrato, regras e um plano
de execução em 6 fases, e a IA trabalhou dentro dela. O que a especificação travava:

| Bloco | O que eu fixei |
|---|---|
| Stack | Go com `net/http` da biblioteca padrão (sem framework), AWS SDK v2, DynamoDB no LocalStack, Angular, `docker compose up` sem passo manual |
| Contrato | Os 4 endpoints, o formato exato do evento, o envelope `{"errors":[{"field","message"}]}`, `items` na listagem, `by_tool` como objeto com as 3 chaves sempre presentes, `last_activity` |
| Validação | Regra por campo e, explicitamente, **acumular todos os erros, nunca parar no primeiro**; rejeitar `NaN`/`Inf`; `timestamp` com fuso obrigatório, normalizado para UTC, nunca no futuro, validado contra relógio injetável |
| Semântica em aberto | `404` só para developer sem nenhum evento; mês vazio de developer conhecido é `200` zerado; `limit` fora de 1–100 é `400`, sem truncar em silêncio; mês em UTC |
| Modelagem | Single-table com `PK`/`SK` genéricas, `SK = TS#<timestamp UTC largura fixa>#<event_id>`, item-trava `EVT#<id>` / `META` na mesma `TransactWriteItems`, zero `Scan`, agregação on-read |
| Precisão monetária | Custos em `int64` micro-USD com `math.Round(cost * 1_000_000)`, JSON continuando em dólares |
| Não-funcionais | 12-factor com validação no startup, `log/slog` em JSON com `request_id`, timeouts explícitos, graceful shutdown, CORS restrito a uma origem e **nunca** `*` |
| Infra | `init-aws.sh` idempotente e executável, Dockerfile multi-stage com runtime não-root `uid 10001` e target `test`, healthchecks encadeados no compose, seed com válidos + inválidos + 1 duplicado |
| Testes | Unitários de domínio, **contrato do repositório rodado contra memória e LocalStack**, teste concorrente do mesmo `event_id` sob `-race`, handlers com `httptest`, frontend com `HttpTestingController` |
| Disciplina | "Nunca afirme que um build, container ou teste passou sem executá-lo"; requisitos essenciais antes de qualquer diferencial; e manter este `docs/IA.md` sem inventar métricas |

O texto integral da especificação está no histórico do repositório; aqui ele aparece estruturado porque o que
importa para quem avalia é **o que foi exigido**, não a transcrição.

---

## 3. Onde a IA foi aplicada, problema a problema

Cada linha é um problema que eu precisei resolver, o que a IA fez nele e o que eu executei para aceitar o
resultado. A direção e o critério de aceite são meus; o que a IA entregou foi insumo até passar na verificação.

| Problema a resolver | Como usei a IA | Como eu aceitei o resultado |
|---|---|---|
| Modelar a tabela para atender todas as consultas sem `Scan` | Pedi a modelagem explicada **antes** do código, com as alternativas e o custo de cada uma | Aprovei a chave composta depois de ver por que GSI e partição por mês saem mais caros (§6); conferi com `Query` real no LocalStack |
| Garantir `409` mesmo com `timestamp` ou `developer_id` diferentes | Levei o requisito e pedi a solução transacional, consultando a documentação atual do SDK em vez de memória | Teste de contrato nas duas implementações + `curl` provando que o duplicado não grava nada |
| Acumular todos os erros de validação, inclusive tipos errados | Pedi decodificação campo a campo depois de eu descobrir que a struct direta perdia o segundo erro | Teste com dois campos de tipo errado e `curl` com payload inteiro inválido |
| Somar custos sem erro de ponto flutuante | Especifiquei micro-USD em `int64`; a IA implementou o tipo e a serialização | Testes de arredondamento (28.13 → 28130000) e de 1 milhão de micro-transações somando exatamente US$ 1 |
| Subir tudo com um comando, sem passo manual | Pedi os healthchecks encadeados e o seed como serviço que roda e sai | `docker compose down -v && up --build` do zero, e o job `smoke` no CI fazendo o mesmo |
| Rodar `-race` sem gcc no Windows | Descrevi a limitação do meu ambiente e pedi uma saída | Target `test` no Dockerfile e serviço `tests` no compose; `-race` executado no container e no CI |
| Provar que o repositório em memória equivale ao DynamoDB | Pedi **um** conjunto de casos rodado contra as duas implementações | O teste rodado contra a versão antiga do `dynamo.go` **falha** no caso do `next_token`; com a correção, passa |
| Tela consumindo a API com estados explícitos | Pedi estado como união discriminada, 404 como vazio e paginação por `next_token` | `ng test`, `ng build` de produção e a tela aberta no navegador percorrendo cada estado |
| Listar todos os developers sem `Scan`, para o painel do admin | Levei o problema, não a solução: a modelagem de hoje responde "o que esta pessoa consumiu" e não "quem são todas". Pedi as opções com o custo de cada uma | Escolhi o item-registro na mesma transação do evento. **Exigi que fosse `Update` sem condição**: um `Put` com `attribute_not_exists` cancelaria a transação no segundo evento da mesma pessoa e viraria um 409 indevido. Teste de contrato cobrindo exatamente esse caso, nas duas implementações |
| Separar o que o admin vê do que cada pessoa vê, sem duplicar tela | Pedi que as duas visões bebessem da mesma API, e que a ordenação por custo fosse regra de domínio e não da tela | `SummarizeSquad` testada no domínio (ordem, desempate, totais); a tela só renderiza na ordem que recebeu. Testes de componente cobrindo os dois perfis |
| Exportar o painel em formato que abra no Excel em pt-BR | Pedi o caminho mais simples que funcionasse de verdade, e perguntei o que quebra | O detalhe que eu não sabia e verifiquei: separador `;` (o Excel pt-BR usa vírgula decimal) e BOM UTF-8 (sem ele, "Previsão" vira "PrevisÃ£o"). Baixei o arquivo pelo navegador e conferi os bytes |
| Encontrar divergências entre o código e a minha especificação | Rodei o agente revisor e pedi auditoria do repositório contra o prompt original | As divergências achadas estão na §5; eu decidi quais corrigir e exigi um teste por correção |

**Documentação em vez de memória:** antes de escrever o repositório, a IA consultou via Context7 o `BaseEndpoint`,
o `TransactionCanceledException.CancellationReasons` e o `NewQueryPaginator` do `aws-sdk-go-v2`, e o guia da versão
do Angular usada (`@Service()`, `HttpClient` disponível sem `provideHttpClient`). Isso foi uma regra do
`CLAUDE.md`, não iniciativa da ferramenta — as duas APIs mudaram muito e gerá-las de memória produz código que não
compila.

---

## 4. O que eu verifiquei pessoalmente

- **Rodei o sistema do zero:** `docker compose down -v && docker compose up --build`, abri `localhost:4200`, usei os
  atalhos, registrei evento pela tela e percorri os estados (sucesso, vazio, erro, mês sem uso).
- **Testei a API com `curl`:** evento válido (201), payload inteiro inválido (400 com todos os erros), reenvio do
  mesmo `event_id` (409) e `/health`.
- **Li o código das camadas** e consigo explicar o caminho de uma requisição do handler até o DynamoDB, incluindo
  por que a interface do repositório está declarada no service.
- **Exigi que o que não foi feito ficasse escrito:** autenticação não entrou, e a tela tem um seletor de perfil,
  não um login. Pedi que isso estivesse explícito na tela, no README e no `docs/PAINEL-ADMIN.md`, junto com o
  desenho de como eu fecharia — gateway validando o JWT, autorização em middleware do `handler`, e por que não no
  service. Um login falso seria pior que nenhum.
- **Revisei e assumo as decisões:** chaves `PK`/`SK` e a trava `EVT#`, micro-USD, `404` × `200` zerado no resumo,
  CORS restrito em vez de proxy no nginx, e `limit` inválido respondendo 400 em vez de truncar.

---

## 5. Problemas encontrados na revisão e como foram corrigidos

Esta é a parte que eu considero mais honesta do registro: o que a primeira versão errou. Cada correção entrou com
um teste que reproduz o problema.

| Problema na versão gerada | Como foi detectado | Correção |
|---|---|---|
| Com **dois** campos numéricos de tipo errado, o segundo sumia do 400: o `encoding/json` deixava o campo valendo 0, que passava em `cost_usd >= 0` | Eu, na revisão do código | Decodificação campo a campo (`handler/decode.go`), com teste dos dois campos |
| Com `limit` igual ao número de itens restantes, o DynamoDB devolvia `next_token` para uma página vazia, e o repositório em memória não fazia isso. O README afirmava "mesma semântica" sem prova | Eu, na revisão do código | `Limit = limit + 1` e teste de contrato nas duas implementações. O teste falha com o código antigo |
| `developer_id` aparado na gravação, mas não na consulta: `" alice"` gravava `alice` e `GET /developers/%20alice` dava 404 | Eu, na revisão do código | Mesmo `TrimSpace` nas consultas |
| Conteúdo depois do JSON (`{…} lixo`) era aceito com 201; rota e método errados respondiam texto puro | Eu, na revisão do código | 400 para conteúdo extra; 404/405 no envelope `{"errors":[…]}` |
| A primeira versão **somava `quantity` entre ferramentas** (ACUs + requisições + tokens), contrariando a especificação, e o contrato divergia dela: listagem em `events`, `by_tool` como lista, sem `last_activity` | Minha auditoria do código contra a especificação | `total_quantity` removido; `by_tool` como objeto com as 3 chaves; `last_activity` em UTC (`null` no mês vazio); listagem em `items`. Na tela, o card "Quantidade" virou "Última atividade" e toda quantidade aparece com a unidade da ferramenta |
| `NaN` e `Inf` são barrados pelo `encoding/json` via HTTP, mas a validação chamada direto em Go usava só `<= 0` / `< 0` | Auditoria do código contra a especificação | `math.IsNaN`/`math.IsInf` em `domain.ValidateEvent`, com testes |
| O seed deixava o mês corrente vazio se rodasse no dia 1 | Eu, na revisão do código | Eventos presos ao início do mês, verificado simulando "dia 1, 00:30" |
| Script de init versionado sem permissão de execução (commit no Windows). Funcionava local porque o Docker Desktop monta como 0777 | Job `smoke` do CI (`Permission denied` no log do LocalStack) | `git update-index --chmod=+x` |
| No CI, a IA supôs que `docker compose wait` imprimia só o código de saída | CI falhou com o seed tendo funcionado | Leitura do código via `docker inspect` |
| Template Angular misturando `@switch` e `@if` para os estados | Revisão do código | Uma única cadeia `@if` sobre `@let`, que também estreita o tipo |
| O `<select>` de ferramenta exibia **Devin** e o `POST /events` ia com **copilot**: o `[value]` no `<select>` era escrito antes de as `<option>` existirem, e escolher a opção já exibida não dispara `change` | Revisão final antes do envio, percorrendo a tela no navegador e comparando o corpo do POST com o que estava exibido | Cada `<option>` declara `[selected]`, com o signal como fonte única da verdade; teste novo compara a ferramenta exibida com a enviada e **falha** no código antigo |
| O cabeçalho do resumo mostrava "Dezembro **De** 2026": um `text-transform: capitalize` capitalizava cada palavra do mês em pt-BR | Revisão final antes do envio | `text-transform` removido; `formatMonthLabel` capitaliza só a inicial |
| "Carregar mais eventos" **nunca aparecia** com os dados do seed: a tela pedia 10 por página e nenhum developer tem mais que 8 eventos, então o diferencial de paginação não era demonstrável ao vivo | Revisão final antes do envio | Página de 5 eventos; a paginação aparece já na primeira busca, e os testes acompanham o novo limite |
| A coluna "ID" repetia `a0000000` em quase todas as linhas, porque os `event_id` do seed só variavam no último segmento | Revisão final antes do envio | `event_id` do seed passou a variar nos 8 primeiros caracteres, que é o trecho exibido |
| `developer_id` e `quantity` não tinham teto: um id de 5000 caracteres e `quantity: 1e200` eram **aceitos com 201**. A partition key é `DEV#<developer_id>` e o DynamoDB limita partition key a 2048 bytes; o tipo `Number` vai até ~9,99e125. Ou seja, a validação passava e o erro só apareceria no banco, como 500 | Devolutiva do case apontou o risco; reproduzi por `curl` e constatei que o resultado era 201, e não 500 como descrito | Tetos de 100 caracteres e 1e12 validados no `domain`, acumulando com os demais erros. Os casos de teste falham sem os tetos |
| Cancelamento de transação por `TransactionConflict` virava 500: o `conditionFailed` só reconhecia `ConditionalCheckFailed`, e qualquer outro motivo caía no erro genérico. O retryer padrão do SDK não repete esse código (conferido no código do SDK) | Devolutiva do case; confirmado lendo `dynamo.go` e o mapeamento de erro do handler | `transactWithRetry` repete até 3 vezes, com espera crescente e respeitando o contexto, e nunca repete quando a condição falhou (que é o 409). Testado com um cliente falso; o teste falha com o teto de tentativas em 1 |
| O README dizia que a demonstração do evento inválido também podia ser feita pela tela. Não pode: os campos numéricos do formulário têm `min`, e o navegador barra `quantity = 0` antes de a API ser chamada | Revisão final antes do envio, tentando reproduzir o 400 pela tela | Texto corrigido: pela tela entra o evento válido; o 400 com todos os erros é demonstrado por `curl` |
| Duas tabelas do README estavam quebradas (uma linha de variável de ambiente fora da tabela e a linha dos testes de handler sem a primeira célula), e dois trechos descreviam mensagens diferentes das que o código responde | Revisão final antes do envio | Tabelas corrigidas e textos alinhados ao código |
| Edição automática gerou um `\n` literal no `seed.sh` | Revisão do arquivo antes de rodar | Corrigido |
| Edições automáticas de vários arquivos falharam em silêncio porque o checkout no Windows estava em CRLF e os padrões esperavam LF; o código ficou com chaves `pk`/`sk` antigas | `go vet` (erro de tipo) e conferência com `grep` antes de rodar | Arquivos normalizados para LF, `*.go text eol=lf` no `.gitattributes` e cada trecho conferido |
| O hook de `gofmt` não formatou uma edição (Go fora do PATH da sessão) | `gofmt -l` antes do commit e no CI | Formatação manual; o CI falha se algo escapar |
| Após adicionar botão no `<header>`, `el.querySelector('button')` nos testes passou a pegar o botão do cabeçalho em vez do submit | Execução do `ng test` após editar o template | Seletor ajustado para `button[type="submit"]` |
| Depois de alterar o frontend, `localhost:4200` ainda servia a versão anterior (container criado antes do commit) | `docker compose ps` e `curl` no HTML servido | `docker compose up -d --build frontend` e conferência do novo bundle |
| A IA escreveu no README uma frase na minha voz ("revisada por mim") e colocou coautoria nos commits sem eu pedir | Revisão do texto e do `git log` | Frase reescrita em termos neutros; coautoria removida |
| A mensagem de um commit descreveu mudanças de frontend que já estavam em outro commit | Conferência do `git log` | Registrado aqui; o histórico público não foi reescrito |
| Duas ferramentas editavam a mesma pasta ao mesmo tempo, com risco de uma sobrescrever a outra | Conferência dos horários de modificação | Trabalho isolado num `git worktree`; conflitos do rebase resolvidos arquivo a arquivo |
| Este `docs/IA.md` listava como "prompt inicial" o prompt de preparação do ambiente, e não a especificação que eu de fato usei | Eu, lendo o documento | Seção substituída pela especificação real |

---

## 6. Sugestões que eu modifiquei ou descartei

| Sugestão | Decisão | Por quê |
|---|---|---|
| Hook usando `$CLAUDE_FILE_PATHS` | Substituído por um script que lê o caminho do JSON recebido no stdin | A variável não existe; o hook rodaria sem arquivo e falharia em silêncio |
| GSI por timestamp | Descartado | A sort key composta `timestamp#event_id` já ordena, sem o custo de escrita e a consistência eventual de um índice |
| Partição por mês (`DEV#dev-123#2026-12`) | Descartado | "Eventos mais recentes" passaria a atravessar várias partições |
| Reduzir `limit > 100` para 100 em silêncio | Descartado: responde 400 | Erro explícito é mais fácil de depurar, e é o que a especificação pede |
| Proxy de `/api` no nginx | Descartado: CORS restrito | A API precisa ser consumível direto pelo navegador; a origem fica explícita e `*` é recusado no startup |
| Go 1.22 no `go.mod` | Ficou 1.25 | É o mínimo do `aws-sdk-go-v2` atual; ainda cumpre o "1.22+" |
| `OnPush` implícito (padrão da versão) | Declarado explicitamente | Regra do projeto, e funciona igual em versões anteriores |
| Contadores pré-agregados por mês | Adiado | Resumo O(1), mas cada escrita teria de manter contadores em sincronia. Está registrado no README como a evolução se o volume por developer crescer |

---

## 7. Conformidade com a especificação

Todos os itens da §2 foram conferidos no código. A coluna da direita diz o que foi **executado**, não só lido.

| O que a especificação pedia | Como foi verificado |
|---|---|
| Nunca somar `quantity` entre ferramentas; `by_tool` objeto; `last_activity`; listagem em `items` | Teste do contrato JSON (`TestSummaryJSON`), testes no Angular e `curl` no compose |
| Custos em `int64` micro-USD com `math.Round` | 28.13 → 28130000, 1 milhão de micro-transações somando US$ 1 exatos, ida e volta no DynamoDB |
| `NaN`/`Inf` rejeitados | Testes de `quantity` e `cost_usd` com `NaN`, `+Inf` e `-Inf` |
| Validação acumulando todos os erros | Teste do acúmulo dos 6 erros e `curl` com payload inteiro inválido |
| Zero `Scan`; chaves `PK`/`SK`, `TS#…`, trava `EVT#<id>` / `META` | Teste de contrato contra o LocalStack e inspeção da tabela no compose |
| `404` × `200` zerado no resumo | Testes de handler e `curl` no mês anterior do `dev-789` → 200 zerado com `last_activity: null` |
| 12-factor validado no startup, `*` recusado no CORS | `config_test.go`, com todos os erros de configuração reportados juntos |
| `request_id` nos logs e na resposta | Testes de handler; `curl -H "X-Request-ID: demo-42"` e o mesmo id no log JSON |
| 500 sem vazar erro interno | `TestErroInternoNaoVazaDetalhes` |
| Runtime não-root `uid 10001`, `HEALTHCHECK`, target `test`, serviço `tests` | API `healthy` no compose, container rodando como `10001:10001`, `tests` passando com `-race` |
| `docker compose up` sem passo manual | Subida do zero e job `smoke` no CI |
| Seed com developers de perfis diferentes, um sem eventos no mês corrente, 1 duplicado | 7 developers e 36 eventos válidos espalhados por 12 meses: 40 respostas, 0 falhas |
| `go test -race` e teste concorrente do mesmo `event_id` | 8 goroutines no contrato, `-race` no container `tests` e no CI |
| `docs/openapi.yaml` cobrindo todas as rotas | Job `openapi` do CI, que falha se alguma rota sumir da spec |
| Frontend: estados, unidades, "Última atividade", "Tentar novamente", 503, "Carregar mais" | Testes Vitest, build de produção e a tela percorrida no navegador |

---

## 8. Limites que eu observei na ferramenta

Registro o que a IA errou porque isso é parte honesta de usá-la, e porque mostra onde a revisão humana é
obrigatória:

- **Desvia da especificação sem avisar.** A primeira versão contrariou o meu contrato em pontos concretos
  (somava `quantity` entre ferramentas, `by_tool` como lista, sem `last_activity`) e o desenho (float em vez de
  micro-USD, proxy em vez de CORS). Nada disso aparece como erro: compila, passa nos testes que ela mesma escreveu
  e parece pronto. Só apareceu quando eu auditei o código **contra o prompt**, linha a linha.
- **Afirma mais do que provou.** O README dizia que o repositório em memória tinha "a mesma semântica" do DynamoDB
  antes de existir qualquer teste que mostrasse isso. Foi o que me levou a exigir um teste por afirmação.
- **Testes verdes não são tela funcionando.** O bug do `<select>` (exibia Devin, enviava copilot) passou por 16
  testes verdes, build de produção e CI: nenhum deles comparava o que a tela mostra com o que a requisição envia.
  Só caiu abrindo a tela e lendo o corpo do POST.
- **Ruído de processo.** Escreveu uma frase na minha voz no README, colocou coautoria nos commits sem eu pedir e
  descreveu num commit mudanças que estavam em outro. Corrigi os três.
- **Falha em silêncio no ambiente.** Edições que não aplicaram por causa de CRLF no Windows, e o `-race` que não
  compila sem gcc. Nos dois casos a ferramenta seguiu adiante como se tivesse dado certo.

A conclusão prática que eu tiro: a IA acelera a execução e é boa achando classes de bug quando você pede testes
que tentam quebrar o código. Ela não substitui a especificação nem a conferência contra ela — foi exatamente aí
que apareceram os problemas que importavam.

---

## 9. Aprendizados

**O que foi novo para mim**

- **Go (Golang) era novo para mim.** Eu não conhecia a linguagem antes deste case: meu dia a dia é Python, SQL e
  AWS. Não deu para aprender Go e entregar ao mesmo tempo fingindo o contrário, então tratei isso como uma
  restrição explícita do projeto, e não como um detalhe a esconder:
  - Fiquei na **biblioteca padrão** (`net/http`, `encoding/json`, `log/slog`, `testing`). Sem framework, sem
    gerador, sem biblioteca de mock. Menos superfície para aprender e menos código que eu não saberia defender.
  - Pus no `CLAUDE.md` a regra de **explicar a decisão antes de implementar**, justamente porque eu precisava
    entender cada escolha antes de ela virar código que eu teria de sustentar numa arguição.
  - O que eu de fato aprendi fazendo: camadas com a interface declarada por quem consome, erros com contexto
    (`%w`, `errors.Is`, erros sentinela), testes table-driven, relógio injetado para o teste ser determinístico,
    `context` atravessando as chamadas e `-race` como parte da rotina.
  - O que eu ainda não domino e sei que não domino: generics além do trivial, o modelo de concorrência além de
    goroutine com `sync.Mutex` e `context`, e o ecossistema fora da biblioteca padrão.
- **DynamoDB e LocalStack:** modelar a tabela a partir das **consultas**, e não das entidades — a chave composta
  que atende tudo com `Query`, a ordenação lexicográfica garantida pelo timestamp UTC de largura fixa e a transação
  com item-trava para o `409` valer mesmo com outro `timestamp` ou `developer_id`.
- **Dirigir uma ferramenta de IA:** o resultado mudou mais com a qualidade da especificação e das regras do
  repositório do que com qualquer prompt isolado, e a verificação executada é o que separa "parece pronto" de
  "está pronto".
