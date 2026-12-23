# Uso de IA no desenvolvimento

> **Ferramentas:** **Claude Code** (terminal: arquitetura, backend Go, infra, revisão e reestruturação do README) e **Antigravity / Gemini** (evolução do frontend Angular, paginação `next_token`, registro de eventos, tema visual, rebuild Docker e auditoria de aderência ao prompt), usados como par técnico. Eu escrevi a especificação,
> configurei as regras e o agente de revisão, revisei as decisões e decidi o que corrigir. Este registro é
> factual: nenhum tempo ou métrica foi estimado.

## Sumário

1. [Visão geral](#1-visão-geral)
2. [Como eu configurei a IA](#2-como-eu-configurei-a-ia)
3. [Prompts](#3-prompts)
4. [O que foi gerado com IA e como validei](#4-o-que-foi-gerado-com-ia-e-como-validei)
5. [Erros encontrados e corrigidos](#5-erros-encontrados-e-corrigidos)
6. [Sugestões modificadas ou descartadas](#6-sugestões-modificadas-ou-descartadas)
7. [Diferenças entre o prompt inicial e a entrega](#7-diferenças-entre-o-prompt-inicial-e-a-entrega)
8. [Minha visão e aprendizados](#8-minha-visão-e-aprendizados)

---

## 1. Visão geral

| Etapa | O que a IA fez | O que eu fiz | Como foi verificado |
|---|---|---|---|
| Especificação | — | Escrevi o prompt inicial com contrato, regras de validação, modelagem e plano em fases (§3) | — |
| Configuração | Criou os arquivos de regras, skills, agente e hook a partir das minhas instruções | Defini as regras de trabalho e os padrões de cada camada (§2) | Hook testado com um `.go` mal formatado |
| API Go e modelagem | Propôs a modelagem e as camadas, explicou cada decisão **antes** de implementar e escreveu código e testes | Aprovei a modelagem e as decisões de negócio | `go vet`, `go test` e `curl` contra o LocalStack |
| Seed e frontend | Escreveu o seed, a tela inicial, depois paginação (`next_token`), registro (`POST /events`) e paleta azul/laranja | Pedi as melhorias, testei no navegador e escolhi o visual inspirado no Itaú | `ng test` (16 testes), `ng build` e navegador (`:4200`) |
| CI e GitHub | Escreveu o workflow e o Makefile e publicou o repositório | Escolhi repositório público e quais diferenciais priorizar | 3 jobs verdes no GitHub Actions |
| Revisão | Aplicou as correções que eu decidi, cada uma com teste | Revisei o código, encontrei os problemas e decidi o que corrigir (§5) | Cada correção com um teste que reproduz o problema |
| Documentação | Escreveu README e este arquivo | Pedi a estrutura do README, corrigi o prompt inicial registrado aqui e a atribuição dos erros | Releitura e conferência contra o código |

---

## 2. Como eu configurei a IA

Antes de qualquer código, configurei o repositório para **restringir e orientar** a IA, em vez de deixá-la
gerar livremente:

| Artefato | Para quê |
|---|---|
| `CLAUDE.md` | Regras do projeto: consultar a documentação atual antes de usar aws-sdk-go-v2 e Angular; **explicar cada decisão antes de implementar**; preferir menos código bem escrito; nada entra sem `go test` e `go vet` passando; configuração por variável de ambiente; validação que acumula todos os erros |
| `.claude/skills/go-api-layers` | Padrões da API: handler fino, interface do repositório declarada no service, erros sentinela, testes table-driven sem framework de mock |
| `.claude/skills/ddb-localstack` | Padrões do DynamoDB: só `Query` (nunca `Scan`), `ScanIndexForward=false`, `next_token` opaco, idempotência com `attribute_not_exists`, `/health` que consulta o banco de verdade |
| `.claude/skills/angular-estados` | Padrões do frontend: standalone, signals, estado como tipo explícito, service tipado, 404 ≠ erro |
| `.claude/agents/revisor.md` | Agente que revisa o repositório contra os critérios do case e lista só problemas reais |
| `.claude/hooks/gofmt.sh` | Formata cada `.go` editado |
| MCPs | **Context7** (documentação atual do aws-sdk-go-v2), **angular-cli** (guia e documentação do Angular 22) e **dynamodb** |

---

## 3. Prompts

### 3.1 Prompt inicial (especificação)

Contrato da API, regras de validação, modelagem do DynamoDB, frontend, infraestrutura, testes, documentação e um
plano de execução em 6 fases. Texto completo:

<details>
<summary>Ver o prompt inicial completo</summary>

```markdown
Atue como um Staff/Senior Software Engineer focado em entrega enxuta, código legível e engenharia disciplinada.
Sua tarefa é **implementar, testar, subir com Docker Compose e documentar** do zero o case técnico **AI Usage Tracker** (Squad AI Coding Tools · Product Engineering Hub · Itaú Unibanco · vaga Engenharia de TI Júnior).

## Diretrizes de trabalho
- **Simplicidade explicável:** eu vou apresentar esse sistema ao vivo em **15 minutos** e explicar decisões no código durante a entrevista. Prefira soluções pequenas, coesas, idiomáticas e fáceis de defender — sem abstrações desnecessárias ou over-engineering.
- **Honestidade técnica:** nunca afirme que um build, container ou teste passou sem executá-lo no terminal. Se algo falhar ou não puder ser verificado neste ambiente, reporte exatamente o erro ou marque como não verificado.
- **Ordem obrigatória:** entregue e valide **todos os requisitos essenciais ("vai / não vai")** antes de adicionar diferenciais opcionais.
- **Transparência sobre IA:** mantenha um arquivo `docs/IA.md` registrando decisões, ajustes manuais e eventuais erros encontrados durante o desenvolvimento (não invente tempo nem métricas falsas; deixe lacunas marcadas para eu revisar depois).
- **Idioma:** código/identificadores técnicos em inglês; mensagens de erro da API, interface do frontend, comentários curtos quando necessários e documentação (`README.md`, `docs/IA.md`) em **português (PT-BR)**.

## 1. Escopo e Contrato Exato

### Stack obrigatória
- **Backend:** Go **1.22+** (use `net/http` da biblioteca padrão com roteamento por método e path parameter `{developer_id}`, evitando frameworks externos desnecessários) + **AWS SDK for Go v2**
- **Persistência local:** **DynamoDB via LocalStack** (`:4566`), sem conta AWS, com tabela criada automaticamente no startup
- **Frontend:** **Angular 17+** (tela única em `:4200`)
- **Infraestrutura:** `docker compose up` sobe LocalStack, API e Frontend **sem passos manuais**

### Modelo do evento de consumo (`POST /events`)
{ "event_id": "8f14e45f-ceea-4c6a-a1b2-3d4e5f6a7b8c", "developer_id": "dev-123", "tool": "devin",
  "quantity": 12.5, "cost_usd": 28.13, "timestamp": "2026-12-15T10:30:00Z" }

Regras de validação — **acumular e retornar TODOS os erros encontrados, nunca parar no primeiro**:
| Campo | Regra |
| --- | --- |
| `event_id` | Obrigatório, UUID válido |
| `developer_id` | Obrigatório, não vazio após `strings.TrimSpace` |
| `tool` | Exatamente um de: `devin`, `copilot`, `bedrock` |
| `quantity` | Maior que `0` e finito (rejeitar `NaN`/`Inf`). Unidades: `devin` = ACUs, `copilot` = requisições, `bedrock` = tokens |
| `cost_usd` | Maior ou igual a `0` e finito (rejeitar `NaN`/`Inf`) |
| `timestamp` | Obrigatório, formato ISO-8601/RFC3339 válido (ex.: `2026-12-15T10:30:00Z`), normalizado para UTC; **não pode estar no futuro** (validar contra relógio injetável `clock func() time.Time`) |

Payload inválido (`400 Bad Request`) — respeitar exatamente este formato:
{ "errors": [ { "field": "tool", "message": "deve ser um de: devin, copilot, bedrock" },
              { "field": "quantity", "message": "deve ser maior que 0" } ] }
Se o JSON estiver malformado, com corpo vazio ou tipos incompatíveis (ex.: string em campo numérico), retornar `400 Bad Request` no mesmo envelope `errors[]` com mensagem clara.

### Endpoints da API (`:8080`)
1. **`POST /events`**
   - Válido: grava no DynamoDB e responde `201 Created` (retornando o evento persistido com `timestamp` normalizado em UTC).
   - Inválido: responde `400 Bad Request` com todos os erros em `errors[]`.
   - Duplicado (diferencial priorizado): se `event_id` já existir, não grava nem contabiliza duas vezes e responde `409 Conflict` (mesmo que `timestamp` ou `developer_id` sejam diferentes!).
2. **`GET /developers/{developer_id}/events?limit=20`**
   - Retorna eventos do **mais recente para o mais antigo**.
   - `limit` opcional: padrão `20`, mínimo `1`, máximo `100`. Valores inválidos (ex.: `abc`, `0`, `-5`, `101`) retornam `400 Bad Request`.
   - Developer sem nenhum evento: `404 Not Found`.
   - Formato de resposta: { "items": [ { "event_id": "...", "tool": "devin", "quantity": 2.0, "cost_usd": 4.50, "timestamp": "2026-12-15T10:30:00Z" } ] }
   - *(Diferencial após essenciais)* Suportar paginação por cursor opaco (`next_token`) via query param `next_token`, retornando `next_token` quando houver próxima página.
3. **`GET /developers/{developer_id}/summary?month=2026-12`**
   - Resumo mensal do consumo do developer.
   - Se `month` não for informado, usa o mês corrente **em UTC** (via relógio injetável).
   - Se `month` estiver fora de `YYYY-MM` ou mês inválido (`2026-13`, `abc`, `2026-1`), retornar `400 Bad Request`.
   - Semântica de `404` vs `200`:
     - Developer **sem nenhum evento registrado** na base → `404 Not Found`.
     - Developer que **existe** (tem eventos em outros meses), mas **zero eventos no mês consultado** → `200 OK` com `total_cost_usd: 0`, `total_events: 0`, `by_tool` com as 3 ferramentas zeradas e `last_activity: null`.
   - Formato de resposta:
     { "developer_id": "dev-123", "month": "2026-12", "total_cost_usd": 182.40, "total_events": 57,
       "by_tool": { "devin": { "quantity": 40.5, "cost_usd": 91.12, "events": 12 },
                    "copilot": { "quantity": 830, "cost_usd": 33.20, "events": 30 },
                    "bedrock": { "quantity": 152000, "cost_usd": 58.08, "events": 15 } },
       "last_activity": "2026-12-15T10:30:00Z" }
   - `by_tool` deve conter sempre as 3 chaves (`devin`, `copilot`, `bedrock`), mesmo zeradas.
   - `last_activity` é o timestamp UTC mais recente **dentro do mês consultado** (`null` se o mês estiver vazio).
   - **Nunca** somar `quantity` entre ferramentas diferentes (unidades distintas: ACUs, requisições, tokens).
4. **`GET /health`**
   - Executa verificação real no DynamoDB (`DescribeTable` na tabela configurada, com timeout curto ex.: `2s`).
   - Retorna `200 OK` somente se a API estiver ativa **e** a tabela estiver acessível; caso contrário, `503 Service Unavailable`.

## 2. Decisões Arquiteturais Travadas

### Estrutura de pastas
api/cmd/api/main.go · api/internal/{config,domain,service,repository,handler} · api/Dockerfile (builder -> runtime
não-root -> test) · frontend/src/app/{core/services,features/usage-tracker,shared} · frontend/nginx.conf ·
frontend/Dockerfile · infra/localstack/init-aws.sh · scripts/seed.sh (18+ válidos + 3 inválidos + 1 duplicado) ·
docs/IA.md · .github/workflows/ci.yml · .gitattributes · .dockerignore · .gitignore ·
docker-compose.yml (localstack + api + frontend + testes com profile "test") · Makefile · README.md

### Regras de domínio e dados
1. **Modelagem DynamoDB (Single-Table, zero `Scan`):**
   - Chave primária composta: `PK` (String), `SK` (String).
   - **Item de consumo:** `PK`: `DEV#<developer_id>`; `SK`: `TS#<YYYY-MM-DDTHH:MM:SS.nnnnnnnnnZ>#<event_id>` (UTC em largura fixa para ordenação lexicográfica exata; `event_id` desempata eventos no mesmo instante). Atributos: `event_id`, `developer_id`, `tool`, `quantity`, `cost_micro_usd` (ou `cost_usd` em string/number consistente), `timestamp` (UTC RFC3339).
   - **Item sentinela de idempotência (`409 Conflict`):** `PK`: `EVT#<event_id>`; `SK`: `META`. Gravado na mesma transação (`TransactWriteItems`) do item de consumo com `ConditionExpression: attribute_not_exists(PK)` em ambos. Isso garante unicidade global de `event_id` mesmo se reenviado com `timestamp` ou `developer_id` diferente.
   - **Consultas:** Listar recentes: `Query` em `PK = DEV#<id>` com `begins_with(SK, "TS#")`, `ScanIndexForward: false` e `Limit`. Resumo mensal: `Query` em `PK = DEV#<id>` com `begins_with(SK, "TS#<YYYY-MM>-")`, iterando **todas** as páginas (`LastEvaluatedKey`) para não truncar em 1 MB; e uma verificação leve (`Limit: 1`) em `PK = DEV#<id>` apenas quando o mês vier vazio para diferenciar `404` de `200` zerado.
   - **Agregação on-read:** preferir fonte única da verdade (sem tabela de pré-agregação concorrente) e documentar o trade-off no README.
2. **Precisão monetária:** representar custos internamente em **`int64` micro-USD (`1 USD = 1_000_000`)** usando `math.Round(cost * 1_000_000)` para evitar truncamento de ponto flutuante e garantir somas exatas em micro-transações do Bedrock. Converter para JSON exibindo até 2 casas quando inteiro/centavo ou preservando precisão relevante (documentar a regra adotada).
3. **Configuração 12-factor (env vars validadas no startup):** `PORT` (8080), `DYNAMODB_ENDPOINT`, `DYNAMODB_TABLE` (`ai-usage-events`), `AWS_REGION` (`us-east-1`), `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` (`test`/`test` só para LocalStack), `STORAGE_BACKEND` (`dynamodb` | `memory`), `LOG_LEVEL` (`info`), `CORS_ALLOWED_ORIGIN` (`http://localhost:4200` — nunca `*`).
4. **Observabilidade, segurança e ciclo de vida HTTP:** `log/slog` em JSON com `request_id`, método, path, status, latência e erro interno (sem vazar stack traces ou erros crus do AWS SDK em `500`); `http.Server` com timeouts explícitos e **graceful shutdown** (`SIGINT`/`SIGTERM`); middleware de CORS explícito tratando `OPTIONS` preflight restrito a `CORS_ALLOWED_ORIGIN`.

## 3. Frontend Angular 17+ (`:4200`)
Tela única, tipada (`strict: true`, sem `any`), standalone components e Signals:
- **Filtros:** `developer_id` e mês (`type="month"`) + botão de consulta e validação básica.
- **Cards:** Custo total (USD), Total de eventos e Última atividade (ou `"Sem atividade no mês"`).
- **Tabela por ferramenta:** `devin` (`ACUs`), `copilot` (`requisições`) e `bedrock` (`tokens`): quantidade com unidade, eventos e custo.
- **Eventos recentes:** data/hora, ferramenta, quantidade + unidade, custo e `event_id` resumido (+ **"Carregar mais"** com `next_token`).
- **Estados:** carregando (skeleton); erro diferenciando `400`, `404`, `503`/rede + **"Tentar novamente"**; vazio quando o developer existe mas não tem eventos no mês.
- **Acessibilidade:** `<label>` associados, foco visível, contraste `>= 4.5:1`, `aria-live="polite"`.
- **Comunicação:** URL base configurável (`http://localhost:8080`) com o CORS restrito da API — documentar o motivo e a alternativa (proxy no Nginx).
- **Testes:** `api.service.spec.ts` com `HttpTestingController` + `usage-tracker.component.spec.ts` (estados `loading`, `error`, `empty`, cards, tabela, unidades).

## 4. Infraestrutura, Docker e Seed
- `infra/localstack/init-aws.sh` em `/etc/localstack/init/ready.d/`, executável, LF, criando a tabela (`PK` S HASH, `SK` S RANGE, `PAY_PER_REQUEST`) de forma idempotente.
- `api/Dockerfile`: multi-stage — `builder`, `runtime` não-root (`uid 10001`, binário estático, `HEALTHCHECK` em `/health`) e target `test`.
- `frontend/Dockerfile`: multi-stage — build Angular servido por `nginx:alpine` com fallback de SPA.
- `docker-compose.yml`: `localstack` (healthcheck validando que a tabela existe), `api` (`depends_on: service_healthy`, healthcheck em `/health`), `frontend` (`depends_on: api service_healthy`), `tests` com `profiles: ["test"]`.
- `scripts/seed.sh`: **18+ válidos** (3 developers `dev-123`, `dev-456`, `dev-789`; 3 ferramentas; 2+ meses, com um developer sem eventos em um dos meses), **3 inválidos** com múltiplos erros, **1 reenvio duplicado** (409); não abortar nos `400`/`409` esperados e sair com `0` se tudo responder como esperado.
- `Makefile`: `up`, `down`, `seed`, `test`, `test-local`, `lint`, `help`.

## 5. Estratégia de Testes
1. Unitários (`domain`, `service`): validação acumulativa; limites (`quantity` 0, -1, NaN, Inf; `cost_usd` 0 vs -0.01; micro-USD do Bedrock; timestamp 1s no futuro vs `now`; offset `-03:00` virando o mês em UTC; UUID inválido; developer só espaços); resumo em micro-USD, 3 ferramentas, `last_activity`, `month` e `limit` inválidos.
2. Contrato (`repository`): a mesma função contra memória e (build tag `integration`) DynamoDB no LocalStack — ordenação, `limit`, filtro do mês UTC, paginação e `409` com `timestamp`/`developer_id` diferente.
3. Integração concorrente: tabela temporária por teste + goroutines com o mesmo `event_id`, com `go test -race`.
4. Handlers (`httptest`): `201`, `400`, `404`, `409`, `500` (sem vazar mensagem interna), `503` e `/health`.
5. Frontend: `api.service.ts` e `usage-tracker.component.ts`.
6. Diferenciais depois de tudo verde: `next_token` + "Carregar mais", CI e `docs/openapi.yaml`.

## 6. Documentação Final
README: visão geral e comandos; `curl` reais (201, 400, 409, eventos, resumo, health); variáveis de ambiente;
diagrama; modelagem DynamoDB (chaves, sem `Scan`, ordenação UTC, sentinela, on-read vs pré-agregação); decisões e
trade-offs (micro-USD, CORS vs proxy, 404 vs 200 zerado); testes; limitações e evolução para produção (OIDC/IAM,
SQS, Streams → S3/Parquet, OpenTelemetry, PITR, IaC); **roteiro dos 15 minutos**; seção Uso de IA → `docs/IA.md`.
`docs/IA.md`: o que foi gerado com IA, o que foi ajustado ou validado manualmente e quais premissas foram revisadas.

## Plano de Execução
Fase 1 Backend Go (`go vet`, `go test -race`) → Fase 2 Infra e Seed → Fase 3 Frontend → Fase 4 Integração e smoke
→ Fase 5 Diferenciais → Fase 6 Documentação. Comece pela **Fase 1** agora.
```

> Os blocos de código JSON e a árvore de pastas do prompt original foram condensados em linha nesta cópia;
> o conteúdo é o mesmo.

</details>

### 3.2 Prompts de acompanhamento

| Prompt | Resultado |
|---|---|
| "pode começar use as skills necessarias" | A IA explicou a modelagem e as camadas antes de escrever; implementou a API e a infra do backend |
| "pode seguir" | Seed, frontend Angular e compose completo |
| "rode a revisor" | Revisão do código contra os critérios do case; os problemas que encontrei estão na §5 |
| "siga para proxima etapa e suba para o github" | CI, Makefile e publicação; escolhi repositório público e CI + Makefile como próxima etapa |
| "corrija [os achados] e envie" | Correções com um teste para cada problema |
| "use o parecido com o controle de estoque […]" | README reestruturado por seções numeradas |
| "melhora o front […] respeite o pedido e usa o angular 17+" | Paginação com `next_token` ("Carregar mais eventos"), formulário recolhível `POST /events` (`EventComposer`), atalhos (`alice`, `bruno`, `carla`), barra de participação e testes no Vitest |
| "nao tp vendo no localhost 4200" | Identificado container `frontend` antigo no Docker; executado rebuild (`docker compose up -d --build frontend`) |
| "deixe ele mais confort, cores azul e laranja bem itau sabe" | Aplicada paleta confortável azul/laranja inspirada no Itaú (`styles.css` e componentes), revalidado build e container |
| "olhe se todos os requistos do promt esta no github, e melhoore o uso de ia" | Auditoria do código no GitHub (`origin/main`) frente ao prompt original e atualização factual deste `docs/IA.md` |
| "resolva e lembre de mexer no uso de ia" | Contrato do resumo e da listagem alinhado ao prompt inicial (sem soma de `quantity` entre ferramentas, `by_tool` como objeto, `last_activity`, `items`); tela com card "Última atividade" e unidade por ferramenta |
| "corrija as pendências que estão no 7. Diferenças entre o prompt inicial e a entrega" | Trabalho num `git worktree` separado (branch `pendencias-prompt`) para não colidir com outra ferramenta editando a mesma pasta; pacotes `domain`/`config`, micro-USD, `NaN`/`Inf`, `request_id`, CORS restrito, chaves e nomes do prompt, healthcheck, target `test` e serviço `tests` |

---

## 4. O que foi gerado com IA e como validei

| Área | Gerado com IA | Validação |
|---|---|---|
| Validação do evento | `service/event.go`, `handler/decode.go` | Testes table-driven com cada regra e o acúmulo dos 6 erros; `curl` com payload todo inválido |
| Modelagem e repositório | `repository/` (chaves, Query, transação) | Teste de contrato contra memória **e** LocalStack; `curl` provando que um duplicado não grava nada |
| Resumo mensal | `service/summary.go` | Testes de totais, quebra por ferramenta, 0.1 + 0.2 = 0.3, `last_activity` em UTC (inclusive vindo de `-03:00`) e do JSON: `by_tool` objeto com 3 chaves, `last_activity: null` no mês vazio, sem `total_quantity`; `curl` pelo nginx |
| HTTP | `handler/` (rotas, `middleware.go` com `request_id` e CORS) | Testes ponta a ponta com `httptest` para todos os status, CORS, `X-Request-ID` e 500 sem vazamento |
| Configuração e dinheiro | `config/`, `domain/money.go` | `config_test.go`; testes de micro-USD (arredondamento, JSON, soma de 1 milhão de micro-transações) |
| Infra | Dockerfiles (`HEALTHCHECK`, usuário 10001, target `test`), compose (healthchecks, profile `test`), `init-aws.sh`, seed | `docker compose down -v && up` do zero; `docker compose --profile test run --rm tests`; job `smoke` no CI |
| Frontend | Tela, service, estados (`DashboardState`, `LoadMoreState`, `SubmitEventState`), `EventComposer`, tema e 16 testes Vitest | `ng test --watch=false`, `ng build --configuration production`, `curl` em `:4200` e verificação no navegador |
| Documentação | README e este arquivo | Releitura minha; cada afirmação conferida contra o código e a execução |

**Consultas de documentação em vez de memória:** antes de escrever o repositório, a IA consultou via Context7 o
`BaseEndpoint`, o `TransactionCanceledException.CancellationReasons` e o `NewQueryPaginator` do aws-sdk-go-v2. No
Angular, consultou o guia da versão 22 (`@Service()`, `HttpClient` disponível sem `provideHttpClient`).

---

## 5. Erros encontrados e corrigidos

| Problema na versão gerada | Como detectei | Correção |
|---|---|---|
| Com **dois** campos numéricos de tipo errado, o segundo sumia do 400: o `encoding/json` deixava o campo valendo 0, que passava em `cost_usd >= 0` | Eu, na revisão do código | Decodificação campo a campo (`handler/decode.go`), com teste dos dois campos |
| Com `limit` igual ao número de itens restantes, o DynamoDB devolvia um `next_token` que levava a uma página vazia, e o repositório em memória não fazia isso. O README afirmava "mesma semântica" sem prova | Eu, na revisão do código | `Limit = limit + 1` e teste de contrato contra as duas implementações. O teste falha com o código antigo |
| `developer_id` aparado na gravação, mas não na consulta: `" alice"` gravava `alice` e `GET /developers/%20alice` dava 404 | Eu, na revisão do código | Mesmo `TrimSpace` nas consultas |
| Conteúdo depois do JSON (`{…} lixo`) era aceito com 201; rota e método errados respondiam texto puro | Eu, na revisão do código | 400 para conteúdo extra; 404/405 no envelope `{"errors":[…]}` |
| O seed deixava o mês corrente vazio se rodasse no dia 1 | Eu, na revisão do código | Eventos limitados ao início do mês, verificados simulando "dia 1, 00:30" |
| Script de init versionado sem permissão de execução (commit no Windows). Funcionava localmente porque o Docker Desktop monta arquivos como 0777 | Job `smoke` do CI (`Permission denied` no log do LocalStack) | `git update-index --chmod=+x` |
| No CI, a IA supôs que `docker compose wait` imprimia só o código de saída | CI falhou com o seed tendo funcionado | Leitura do código via `docker inspect` |
| Edição automática gerou um `\n` literal no `seed.sh` | Revisão do arquivo antes de rodar | Corrigido |
| Template Angular misturando `@switch` e `@if` para os estados | Revisão do código | Uma única cadeia `@if` sobre `@let`, que também estreita o tipo |
| O hook de `gofmt` não formatou uma edição (Go fora do PATH da sessão) | `gofmt -l` antes do commit e no CI | Formatação manual; o CI falha se algo escapar |
| A IA escreveu no README uma frase na minha voz ("revisada por mim") | Revisão do texto | Reescrita em termos neutros |
| A mensagem de um commit descreveu mudanças de frontend que já estavam em outro commit | Conferência do `git log` | Registrado aqui; o histórico público não foi reescrito |
| Após adicionar botão no `<header>` do dashboard, `el.querySelector('button')` nos testes passou a pegar o botão do cabeçalho em vez do submit | Execução do `ng test` após edição do template | Seletor do teste ajustado para `button[type="submit"]` |
| Após alterar o frontend e subir para o GitHub, `http://localhost:4200` ainda exibia a versão anterior (container Docker criado antes do commit) | Verificação com `docker compose ps` e `curl` no HTML servido | Executado `docker compose up -d --build frontend` e conferido o novo bundle em `:4200` |
| `NaN` e `Inf` são barrados pelo `encoding/json` via HTTP, mas `service.ValidateEvent` (chamada direta em Go) usa apenas `<= 0` / `< 0` | Auditoria do código contra o prompt | `math.IsNaN`/`math.IsInf` em `domain.ValidateEvent`, com testes |
| A primeira versão da API **somava `quantity` entre ferramentas** (`total_quantity` = ACUs + requisições + tokens), contrariando o prompt inicial, e o contrato divergia dele: listagem em `events`, `by_tool` como lista, sem `last_activity` | Minha auditoria do código contra o prompt inicial | `total_quantity` removido; `by_tool` como objeto com as 3 chaves; `last_activity` (UTC, `null` no mês vazio); listagem em `items`. Na tela, o card "Quantidade" virou "Última atividade" e toda quantidade aparece com a unidade da ferramenta. Testes no Go e no Angular cobrem o novo contrato |
| Edições automáticas de vários arquivos não foram aplicadas porque o checkout no Windows estava com fim de linha CRLF e os padrões esperavam LF; o código ficou com chaves `pk`/`sk` antigas | `go vet` (erro de tipo) e conferência com `grep` antes de rodar | Arquivos normalizados para LF, `*.go text eol=lf` no `.gitattributes` e cada trecho conferido |
| O `go test -race` não compila no Windows sem gcc (CGO) | Execução local | Target `test` no Dockerfile (Go com gcc) e serviço `tests` no compose; `-race` executado no container |
| Duas ferramentas editavam a mesma pasta ao mesmo tempo, com risco de uma sobrescrever a outra | Conferência dos horários de modificação dos arquivos | Trabalho isolado num `git worktree`; conflitos do rebase resolvidos arquivo a arquivo |
| O `docs/IA.md` listava como "prompt inicial" o prompt de preparação do ambiente, e não a especificação que eu de fato usei | Eu, lendo o documento | §3.1 substituída pelo prompt real |

---

## 6. Sugestões modificadas ou descartadas

| Sugestão | Decisão | Por quê |
|---|---|---|
| Hook com `$CLAUDE_FILE_PATHS` | Substituído por um script que lê o caminho do arquivo do JSON recebido no stdin | A variável não existe no Claude Code; o hook rodaria sem arquivo e falharia em silêncio |
| GSI por timestamp | Descartado | A sort key composta `timestamp#event_id` já ordena, sem o custo de escrita e a consistência eventual de um índice |
| Partição por mês (`DEV#alice#2026-12`) | Descartado | "Eventos mais recentes" passaria a atravessar várias partições |
| Reduzir `limit > 100` para 100 sem avisar | Descartado: responde 400 | Erro explícito; também é o que o prompt inicial pede |
| Go 1.22 no `go.mod` | Ficou 1.25 | É o mínimo do aws-sdk-go-v2 atual; ainda cumpre o "1.22+" |
| OnPush implícito (padrão do Angular 22) | Declarado explicitamente | Regra do projeto (skill `angular-estados`) |

---

## 7. Diferenças entre o prompt inicial e a entrega

Todos os itens do prompt inicial (§3.1) foram conferidos no código e estão atendidos. A coluna "Como foi
verificado" diz o que foi executado, não só lido.

| O prompt pedia | O que está entregue | Como foi verificado |
|---|---|---|
| **Nunca somar `quantity` entre ferramentas** | Sem total de quantity; cada ferramenta com a sua unidade | Teste do JSON (`TestSummaryJSON`) e `curl` |
| `by_tool` como objeto, `last_activity`, listagem em `items` | Igual ao prompt | Testes Go e Angular; `curl` no compose |
| Custos em `int64` micro-USD com `math.Round(cost * 1_000_000)` | `domain.MicroUSD`; gravado como `cost_micro_usd`; JSON em dólares (`28.13`) | Testes: 28.13 → 28130000, 1 milhão de micro-transações somando exatamente US$ 1, ida e volta no DynamoDB; `curl` com 28.13 |
| `NaN`/`Inf` rejeitados | `math.IsNaN`/`math.IsInf` em `domain.ValidateEvent` | Testes de `quantity` e `cost_usd` com `NaN`, `+Inf` e `-Inf` |
| Pacotes `config` e `domain`; `service` com a porta `EventRepository` | `internal/config`, `internal/domain` (puro), `internal/service` | `go vet`, `go test` |
| Variáveis `DYNAMODB_TABLE`, `STORAGE_BACKEND`, `LOG_LEVEL`, `CORS_ALLOWED_ORIGIN` validadas no startup | `config.Load` acumula todos os erros; `*` recusado no CORS | `config_test.go` |
| CORS restrito com `OPTIONS` preflight, nunca `*` | Middleware `cors`; o frontend chama `:8080` pelo token `API_BASE_URL`; o nginx só faz o fallback de SPA | Testes de handler; `curl` com `Origin`; tela carregando no navegador sem erro de CORS |
| `request_id` nos logs | Middleware: reaproveita um `X-Request-ID` válido ou gera; volta no header e vai em todo log | Testes de handler; `curl -H "X-Request-ID: demo-42"` e o mesmo id no log JSON |
| 500 sem vazar erro interno | Mensagem genérica com o `request_id` | `TestErroInternoNaoVazaDetalhes` |
| Chaves `PK`/`SK`, `TS#…`, sentinela `EVT#<id>` / `META` | Igual ao prompt | Contrato contra o LocalStack; `scan` da tabela no compose |
| `infra/localstack/init-aws.sh`, tabela `ai-usage-events` | Igual ao prompt | Subida do zero com `docker compose up` |
| Healthcheck da API, runtime não-root `uid 10001`, target `test`, serviço `tests` com profile | `HEALTHCHECK` chama `/api -healthcheck` (distroless sem shell); `USER 10001:10001`; `docker compose --profile test run --rm tests` | API ficou `healthy` no compose; o container roda como `10001:10001`; `tests` passou com `-race` |
| Frontend depende da API saudável | `depends_on: api: service_healthy` | Subida do zero |
| Seed com `dev-123`/`dev-456`/`dev-789`, um developer sem eventos num mês, 1 duplicado (409) | `dev-789` só no mês corrente; o mês anterior dele é o estado vazio | Seed com 25 ok e 0 falhas; `curl` no mês anterior do `dev-789` → 200 zerado com `last_activity: null` |
| `go test -race` e teste concorrente com o mesmo `event_id` | 8 goroutines no contrato; `-race` no CI e no container `tests` | `tests` (Linux) passou com o contrato contra o LocalStack |
| `Makefile` com `up`, `down`, `seed`, `test`, `test-local`, `lint`, `help` | Todos, mais `reset`, `logs`, `test-integration` | — |
| `docs/openapi.yaml` | OpenAPI 3.0.3 com os 4 endpoints, validado no CI | Job `openapi` do CI |
| Frontend: "Última atividade", unidades, `event_id` resumido, "Tentar novamente", mensagem de 503 | Todos implementados, mais extras (registro de evento, atalhos, paleta) | 16 testes Vitest, build de produção e navegador |
| README com roteiro dos 15 minutos | Seção de roteiro cronometrado | — |

**Limitação do ambiente:** no Windows sem gcc, o `go test -race` local não compila (o detector precisa de CGO).
O `-race` foi executado no container `tests` e roda no CI, ambos em Linux.

---

## 8. Minha visão e aprendizados

### O que foi novo para mim

- **Go:** organizar uma API em camadas (handler, service, domain, repository) com a biblioteca padrão, tratar
  erros com contexto (`%w`, `errors.Is`) e escrever testes table-driven sem framework de mock.
- **DynamoDB e LocalStack:** modelar a tabela a partir das consultas, e não das entidades. Isso inclui a chave
  composta `PK`/`SK` que atende tudo com `Query` (sem `Scan`), a ordenação pelo `SK` em UTC com largura fixa e a
  transação com item-trava para garantir o `409` mesmo com `timestamp` ou `developer_id` diferente.

### O que verifiquei pessoalmente

- **Rodei o sistema:** subi o `docker compose`, abri `localhost:4200`, usei os atalhos e o registro de evento e
  conferi os estados da tela.
- **Testei a API com `curl`:** eventos válidos (201), inválidos com todos os erros (400) e duplicados (409).
- **Li o código das camadas** e consigo explicar o fluxo de uma requisição do handler até o DynamoDB.
- **Revisei as decisões:** chaves `PK`/`SK` e a trava `EVT#`, custos em micro-USD, `404` × `200` zerado no resumo
  e CORS restrito em vez de proxy.

### Onde a IA mais ajudou

- **Velocidade de entrega:** API, infraestrutura, frontend, seed, CI e documentação ficaram de pé rápido, o que
  sobrou tempo para revisar e corrigir.
- **Achar bugs:** a revisão e os testes pegaram erros reais que passariam despercebidos (§5), como o segundo erro de
  tipo sumindo do 400, o `next_token` levando a uma página vazia e o script do LocalStack sem permissão de execução
  em Linux.
- **Documentação atual em vez de memória:** a consulta à documentação do aws-sdk-go-v2 (Context7) e do Angular 22
  evitou APIs desatualizadas.

### Onde a IA atrapalhou (fatos registrados)

- **Desviou da especificação:** a primeira versão não seguiu o meu prompt em pontos de contrato (somava `quantity`
  entre ferramentas, `by_tool` como lista, sem `last_activity`) e de desenho (float em vez de micro-USD, proxy em
  vez de CORS). Só percebi auditando o código contra o prompt (§5 e §7).
- **Afirmações sem prova:** o README dizia que o repositório em memória tinha "a mesma semântica" do DynamoDB antes
  de existir um teste que provasse isso.
- **Ruído no processo:** escreveu no README uma frase na minha voz, colocou coautoria nos commits sem eu pedir e
  escreveu a mensagem de um commit descrevendo mudanças que estavam em outro. Corrigi os três.
- **Ambiente:** edições automáticas que falharam em silêncio por causa do fim de linha CRLF do Windows, e o `-race`
  que não roda sem gcc, o que exigiu o container de testes.

