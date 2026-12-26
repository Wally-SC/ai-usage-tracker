# AI Usage Tracker — consumo de ferramentas de IA por pessoa desenvolvedora

[![CI](https://github.com/Wally-SC/ai-usage-tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/Wally-SC/ai-usage-tracker/actions/workflows/ci.yml)

Sistema que **recebe eventos de consumo** de Devin, GitHub Copilot e Amazon Bedrock, **valida, grava no DynamoDB**
e mostra, numa tela Angular, **quanto cada pessoa desenvolvedora consumiu no mês**.

> **Em uma frase:** uma API Go em três camadas (handler → service → repository) grava cada evento numa tabela
> DynamoDB cuja chave `DEV#<developer>` / `TS#<timestamp>#<event_id>` atende **todas** as consultas com `Query` (sem
> `Scan`). Uma transação com item-trava garante que o mesmo `event_id` nunca é contado duas vezes.

| Componente | Tecnologia | Porta |
|---|---|---|
| API | Go 1.25, `net/http` da biblioteca padrão | 8080 |
| Banco | DynamoDB no LocalStack 3.8 | 4566 |
| Frontend | Angular 22 (standalone, signals), servido por nginx; chama a API direto (CORS) | 4200 |

---

## Sumário

1. [Como rodar e testar](#1-como-rodar-e-testar)
2. [Demonstração rápida](#2-demonstração-rápida)
3. [API](#3-api)
4. [Arquitetura](#4-arquitetura)
5. [Modelagem do DynamoDB](#5-modelagem-do-dynamodb)
6. [Cálculo do resumo mensal](#6-cálculo-do-resumo-mensal)
7. [Frontend](#7-frontend)
8. [Tratamento de erros](#8-tratamento-de-erros)
9. [Estratégia de testes](#9-estratégia-de-testes)
10. [Seed](#10-seed)
11. [Decisões sobre pontos que o case deixou em aberto](#11-decisões-sobre-pontos-que-o-case-deixou-em-aberto)
12. [Trade-offs assumidos](#12-trade-offs-assumidos)
13. [O que ficou faltando e como eu faria](#13-o-que-ficou-faltando-e-como-eu-faria)
14. [Cobertura dos critérios do case](#14-cobertura-dos-critérios-do-case)
15. [Uso de IA](#15-uso-de-ia)

---

## 1. Como rodar e testar

Pré-requisito: Docker com Compose v2.

```bash
docker compose up --build
```

Depois abra **http://localhost:4200** e escolha um dos sete developers nos atalhos. **Não há passo manual:**

| Ordem | Serviço | O que faz |
|:-:|---|---|
| 1 | `localstack` | Sobe o DynamoDB local. `infra/localstack/init-aws.sh` cria a tabela `ai-usage-events` (idempotente). O healthcheck só fica verde quando a tabela existe |
| 2 | `api` | Sobe só depois do LocalStack saudável (`depends_on: service_healthy`). Fica saudável pelo próprio `HEALTHCHECK` da imagem (`/api -healthcheck`, que faz GET em `/health`) |
| 3 | `seed` | Espera o `/health` da API, envia os eventos de exemplo e encerra |
| 4 | `frontend` | Sobe quando a API está saudável. O nginx serve o Angular; o navegador chama a API direto em `:8080` (CORS) |

Verificado subindo do zero (`docker compose down -v && docker compose up --build`), e o CI faz o mesmo a cada push.

Para preparar uma demonstração, `make demo` faz essa sequência inteira num comando: apaga os dados, sobe tudo,
espera o seed terminar (e falha se ele sair com código diferente de 0) e confere que a API, os dados e o frontend respondem.
`make check` roda só a conferência, útil para confirmar que o ambiente continua de pé antes de apresentar.

### Testes

```bash
# Go com -race, no Docker (não precisa de Go nem gcc na máquina), incluindo o
# contrato do repositório contra o DynamoDB do LocalStack:
docker compose --profile test run --rm tests

# Ou com as ferramentas locais:
cd api && go vet ./... && go test ./...      # backend: sem Docker, rápido
cd frontend && npx ng test                   # frontend (Vitest)
```

No Windows sem gcc, o `go test -race` local não compila (o detector de corrida precisa de CGO); por isso o
serviço `tests` (profile `test`, fora do `docker compose up` padrão) é o caminho para o `-race`.

### Atalhos (Makefile)

| Comando | Faz |
|---|---|
| `make help` | Lista os comandos disponíveis |
| `make up` | Sobe tudo (`docker compose up --build`) |
| `make reset` | Derruba e apaga os dados, para subir do zero |
| `make test` | Go com `-race` no Docker (profile `test`), inclusive o contrato contra o LocalStack |
| `make test-local` | `gofmt`, `go vet`, `go test -race` e `ng test` com as ferramentas locais |
| `make test-integration` | Roda o contrato do DynamoDB contra o LocalStack (`:4566`) |
| `make lint` | Verifica `gofmt`, `go vet` e build de produção do frontend |
| `make seed` | Roda o seed de novo contra a API local |
| `make logs` | Acompanha os logs JSON da API |

### Frontend em modo dev

```bash
docker compose up localstack api seed   # backend
cd frontend && npm start                # http://localhost:4200, chamando a API em :8080 (CORS)
```

### Variáveis de ambiente (API)

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `8080` | Porta HTTP |
| `DYNAMODB_TABLE` | `ai-usage-events` | Tabela do DynamoDB |
| `AWS_REGION` | `us-east-1` | Região do client |
| `DYNAMODB_ENDPOINT` | *(vazio)* | Endpoint customizado. Vazio usa a AWS real; no compose aponta para o LocalStack |
| `STORAGE_BACKEND` | `dynamodb` | `dynamodb` ou `memory` (sem LocalStack; os dados somem ao reiniciar) |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` ou `error` |
| `CORS_ALLOWED_ORIGIN` | `http://localhost:4200` | Única origem liberada para o navegador. `*` é recusado |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | — | No compose são `test`/`test` (o LocalStack aceita qualquer valor) |

O pacote `internal/config` valida tudo no startup: com qualquer valor inválido a API não sobe, e a mensagem lista **todos** os problemas de uma vez.

### CI (GitHub Actions)

| Job | O que roda |
|---|---|
| `api` | `gofmt` (falha se algo não estiver formatado), `go vet`, `go test -race` |
| `openapi` | Valida YAML e presença das 5 rotas em `docs/openapi.yaml` |
| `frontend` | `npm ci`, `ng test`, `ng build` |
| `smoke` | `docker compose up` de verdade, espera o seed terminar com código 0, roda os testes com `-race` no container (profile `test`, incluindo o **contrato contra o LocalStack**) e confere `/health`, listagem, resumo e o **CORS** (origem do frontend liberada, outra origem não) |

---

## 2. Demonstração rápida

Com o `docker compose up` rodando: um evento válido entra pela API e aparece na tela, e um inválido recebe 400.

O evento válido também pode ser registrado pela própria tela, no botão **"+ Registrar evento"**. Já o evento
inválido precisa ir por `curl`: os campos numéricos do formulário têm `min`, então o navegador barra `quantity = 0`
antes de chamar a API. A validação que acumula todos os erros é do servidor, e é por `curl` que ela aparece.

```bash
# 1. Evento válido (201). Gere um UUID novo a cada execução.
curl -i -X POST localhost:8080/events -H 'content-type: application/json' -d "{
  \"event_id\": \"$(cat /proc/sys/kernel/random/uuid 2>/dev/null || uuidgen)\",
  \"developer_id\": \"demo\",
  \"tool\": \"devin\",
  \"quantity\": 3,
  \"cost_usd\": 6.75,
  \"timestamp\": \"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"
}"
# Na tela (http://localhost:4200), busque "demo": cards, tabela e último evento aparecem.

# 2. Evento inválido (400 com TODOS os erros)
curl -s -X POST localhost:8080/events -d '{"event_id":"x","tool":"gpt","quantity":0,"cost_usd":-1,"timestamp":"2099-01-01T00:00:00Z"}'
# {"errors":[{"field":"event_id",...},{"field":"developer_id",...},{"field":"tool",...},
#            {"field":"quantity",...},{"field":"cost_usd",...},{"field":"timestamp",...}]}

# 3. O mesmo event_id do passo 1 de novo -> 409, e o resumo não conta duas vezes
```

---

## 3. API

| Funcionalidade | Método e rota | Sucesso | Erros |
|---|---|---|---|
| Registrar evento | `POST /events` | 201 | 400 validação · 409 `event_id` repetido · 413 body > 1 MiB |
| Listar eventos | `GET /developers/{id}/events?limit=20&next_token=…` | 200 | 400 parâmetro inválido · 404 developer sem dados |
| Resumo do mês | `GET /developers/{id}/summary?month=2026-12` | 200 | 400 `month` inválido · 404 developer sem dados |
| Resumo da squad | `GET /overview?month=2026-12&limit=10&next_token=…` | 200 | 400 parâmetro inválido |
| Saúde | `GET /health` | 200 | 503 se a tabela não responde |

A API serve **só** essas cinco rotas, na porta **8080**. Abrir `http://localhost:8080/` no navegador responde
`404` com `{"errors":[{"message":"rota não encontrada"}]}`: é o comportamento esperado, não uma falha. Para
conferir se a API está de pé, use `http://localhost:8080/health`.

### Envelope de erro

Todo erro tem o mesmo formato, incluindo rota inexistente (404) e método errado (405, com header `Allow`):

```json
{"errors":[
  {"field":"event_id","message":"deve ser um UUID válido"},
  {"field":"tool","message":"deve ser um de: devin, copilot, bedrock"},
  {"field":"timestamp","message":"não pode estar no futuro"}
]}
```

### `POST /events`

```bash
curl -X POST localhost:8080/events -d '{
  "event_id": "11111111-1111-4111-8111-111111111111",
  "developer_id": "dev-123",
  "tool": "copilot",
  "quantity": 10,
  "cost_usd": 0.1,
  "timestamp": "2026-12-10T09:00:00Z"
}'
# 201 -> o evento normalizado
```

| Campo | Regra | Observação |
|---|---|---|
| `event_id` | UUID | Guardado em minúsculas: o mesmo UUID em maiúsculas conta como duplicado |
| `developer_id` | não vazio | Espaços nas pontas são removidos, na gravação **e** nas consultas |
| `tool` | `devin`, `copilot` ou `bedrock` | |
| `quantity` | > 0 | Obrigatório: ausente ou `null` é erro, não zero |
| `cost_usd` | ≥ 0 | Obrigatório: ausente ou `null` é erro, não zero |
| `timestamp` | ISO-8601 com fuso (perfil RFC 3339), não pode ser futuro | Guardado em UTC |

**A validação acumula todos os erros.** O body é decodificado **campo a campo**, e cada campo com tipo errado
(ex.: `"quantity": "dez"`) gera o seu próprio erro, junto com os erros de regra dos outros campos. Decodificar
direto na struct não serviria: o `encoding/json` reporta só o primeiro erro de tipo e deixa o campo numérico
valendo 0, que passaria em `cost_usd >= 0`. Body que não é objeto, ou com conteúdo depois do objeto, responde 400
com `field: "body"`.

### `GET /developers/{id}/events`

Do mais recente para o mais antigo. `limit` tem padrão 20 e aceita de 1 a 100. Fora disso, responde 400.

```json
{"items":[{"event_id":"…","developer_id":"dev-123","tool":"bedrock","quantity":1500,"cost_usd":0.2,
           "timestamp":"2026-12-11T09:00:00Z"}],
 "next_token":"MjAyNi0xMi0xMFQwOTow…"}
```

O `next_token` só aparece quando existe mesmo outra página (ver §5.5). Erros de `developer_id`, `limit` e
`next_token` vêm juntos numa única resposta.

### `GET /developers/{id}/summary`

Sem `month`, usa o mês corrente (UTC). Como o resumo é calculado: §6.

```json
{"developer_id":"dev-123","month":"2026-12","total_cost_usd":0.3,"total_events":2,
 "by_tool":{"bedrock":{"events":1,"quantity":1500,"cost_usd":0.2},
            "copilot":{"events":1,"quantity":10,"cost_usd":0.1},
            "devin":{"events":0,"quantity":0,"cost_usd":0}},
 "last_activity":"2026-12-11T09:00:00Z"}
```

Não existe total de `quantity`: cada ferramenta mede numa unidade (`devin` = ACUs, `copilot` = requisições,
`bedrock` = tokens), e somar unidades diferentes não tem significado. Num mês sem eventos, `last_activity` é `null`.

### `GET /overview`

O mês inteiro, de todos os developers: é o que o painel do admin consome. Uma linha por developer, no mesmo
formato do resumo individual, **já ordenada por custo decrescente** pela API (ordenar é regra de negócio, não
detalhe de tela: está em `domain.SummarizeSquad`, testada lá).

```bash
curl -s "http://localhost:8080/overview?month=2026-12&limit=10"
```

```json
{
  "month": "2026-12",
  "total_cost_usd": 30.98,
  "total_events": 15,
  "developers": [
    {"developer_id": "dev-789", "month": "2026-12", "total_cost_usd": 18.29, "total_events": 5, "by_tool": {...}, "last_activity": "..."},
    {"developer_id": "dev-901", "month": "2026-12", "total_cost_usd": 0, "total_events": 0, "by_tool": {...}, "last_activity": null}
  ],
  "next_token": "ZGV2LTQ1Ng"
}
```

- **Developer registrado sem eventos no mês entra zerado**, em vez de sumir da lista: quem abre o painel quer
  justamente saber que a pessoa existe e não consumiu.
- **Quantidade não é somada entre developers** — ACU, requisição e token não compartilham unidade. Só custo e
  eventos somam. É a mesma regra do resumo individual.
- Sem `404`: uma squad sem nenhum developer registrado é um painel zerado, não um erro.
- A listagem de developers é uma `Query` numa partição só (`PK = DEVS`), nunca um `Scan` — veja §5.4.

### `GET /health`

200 `{"status":"ok"}` quando a API consegue ler a tabela (`DescribeTable`, com timeout de 2 s); 503 caso
contrário. Ele consulta o banco de verdade, não responde 200 fixo.

---

## 4. Arquitetura

### Caminho dos dados

Quem chama quem, e onde o dado para. Três contêineres de longa duração mais o seed, que roda e encerra.

```mermaid
flowchart LR
    dev(["Pessoa desenvolvedora"])
    cli(["curl ou seed.sh"])

    subgraph fe["frontend :4200"]
        nginx["nginx serve<br/>o bundle Angular"]
    end

    subgraph api["api :8080 — Go, imagem multi-stage, uid 10001"]
        hnd["handler<br/>CORS, request_id, JSON"]
        svc["service<br/>casos de uso"]
        rep["repository.Dynamo<br/>aws-sdk-go-v2"]
        hnd --> svc --> rep
    end

    subgraph ls["localstack :4566"]
        tbl[("ai-usage-events<br/>tabela única, PK + SK genéricas")]
    end

    dev -->|"abre a tela"| nginx
    dev -->|"o navegador chama a API direto,<br/>liberado por CORS_ALLOWED_ORIGIN"| hnd
    cli -->|"POST /events"| hnd
    rep -->|"Query e TransactWriteItems,<br/>nunca Scan"| tbl

    classDef box fill:#eef3fb,stroke:#003399,color:#101b33
    classDef store fill:#fff2e6,stroke:#ec7000,color:#101b33
    classDef ext fill:#ffffff,stroke:#52607a,color:#101b33
    class hnd,svc,rep,nginx box
    class tbl store
    class dev,cli ext
```

Repare que o navegador **não** passa pelo nginx para chegar na API: ele chama `:8080` direto, e quem autoriza é o
`CORS_ALLOWED_ORIGIN`. Foi uma decisão, e está em §12.

### Ordem de subida

O `docker compose up` resolve a ordem sozinho, encadeando healthchecks. Nada de `sleep` nem de passo manual.

```mermaid
flowchart LR
    A["localstack<br/>sobe o DynamoDB local"] -->|"init-aws.sh cria a tabela;<br/>o healthcheck só fica verde depois disso"| B["api<br/>depends_on: service_healthy"]
    B -->|"HEALTHCHECK da própria imagem:<br/>/api -healthcheck faz GET /health"| C["seed<br/>popula e encerra"]
    B -->|"espera a API saudável"| D["frontend<br/>nginx :4200"]

    classDef s fill:#eef3fb,stroke:#003399,color:#101b33
    class A,B,C,D s
```

### Camadas dentro da API

```mermaid
flowchart LR
    C["Navegador<br/>Angular servido pelo nginx :4200"] -->|"HTTP + CORS"| H
    S["curl / seed.sh"] --> H
    subgraph API ["API Go :8080"]
        H["handler<br/>request_id, CORS, HTTP ↔ JSON"] --> SV["service<br/>casos de uso"]
        SV --> D["domain<br/>validação, micro-USD,<br/>resumo, erros"]
        SV --> R{{"EventRepository<br/>(porta no service)"}}
        R -.implementa.-> DY["repository.Dynamo"]
        R -.implementa.-> ME["repository.Memory<br/>(testes)"]
    end
    DY --> DB[("DynamoDB<br/>LocalStack :4566")]
```

```
api/
├── cmd/api/main.go              # Composition root: config, backend, graceful shutdown, -healthcheck
└── internal/
    ├── config/config.go         # Variáveis de ambiente validadas no startup (acumula os erros)
    ├── domain/                  # Puro: sem I/O nem time.Now
    │   ├── event.go             # Tipos, ValidateEvent (acumula todos os erros), erros sentinela
    │   ├── money.go             # MicroUSD (int64): custos exatos, JSON em dólares
    │   ├── summary.go           # Summarize: função pura do cálculo do resumo
    │   └── squad.go             # SummarizeSquad: total da squad e ordenação por custo
    ├── service/service.go       # Porta EventRepository + casos de uso + relógio injetável
    ├── handler/
    │   ├── handler.go           # Rotas, erro de domínio -> status HTTP, 404/405 em JSON
    │   ├── middleware.go        # request_id, log JSON por requisição, CORS restrito
    │   └── decode.go            # Body campo a campo (um erro por campo com tipo errado)
    └── repository/
        ├── keys.go              # Chaves PK/SK: evento, trava e registro
        ├── dynamo.go            # Implementação DynamoDB (Query, TransactWriteItems)
        ├── memory.go            # Implementação em memória, mesma semântica
        └── contract_test.go     # Um contrato, rodado contra as duas implementações
frontend/src/app/usage/          # Ver §7
infra/localstack/init-aws.sh
scripts/seed.sh
```

**Por que essa estrutura?**

| Decisão | Motivo |
|---|---|
| Handler fino | Só decodifica, chama o service e escreve status + JSON. Nenhuma regra de negócio no handler |
| Service sem aws-sdk | Validação e resumo são testáveis em milissegundos, sem banco nem mocks |
| Interface `Repository` declarada **no service** | Quem consome define o contrato de que precisa; o service depende só dela (inversão de dependência) |
| Erros sentinela (`ErrNotFound`, `ErrDuplicate`) | O repository traduz o erro do SDK para erro de domínio; o handler mapeia para 404/409 com `errors.Is`, nunca comparando string |
| Erros sempre com contexto | `fmt.Errorf("salvar evento %s: %w", id, err)`: o log mostra a cadeia inteira |
| Relógio injetado (`service.New(repo, time.Now)`) | Os testes fixam "agora" para "timestamp no futuro" e "mês corrente" serem determinísticos |
| `net/http` da biblioteca padrão | Desde o Go 1.22 o `ServeMux` tem método e path params (`GET /developers/{id}/events`); um framework não traria ganho aqui |

Não-funcionais: **logs JSON** (`log/slog`, nível por `LOG_LEVEL`) com `request_id`, método, rota, status e duração.
O `request_id` vem do header `X-Request-ID` do cliente (se for válido) ou é gerado, e volta no header da resposta.
Erros 500 saem completos no log e, para o cliente, só uma mensagem genérica com o `request_id` (nunca o erro do
AWS SDK). Há **graceful shutdown**: no SIGTERM o servidor para de aceitar conexões e espera
as requisições em andamento por até 10 s. O **Docker é multi-stage**, com binário estático sobre
`distroless/static`, rodando como usuário `10001`, com `HEALTHCHECK` que chama o próprio binário (`/api -healthcheck`), já que a imagem não tem shell nem curl. O Dockerfile tem também o target `test` (Go com gcc, para o `-race`).

---

## 5. Modelagem do DynamoDB

### Um evento, três itens, uma transação

```mermaid
flowchart LR
    post["POST /events<br/>event_id, developer_id, tool,<br/>quantity, cost_usd, timestamp"]

    subgraph tx["Uma TransactWriteItems: ou grava os três, ou nenhum"]
        direction TB
        g["Trava<br/>PK = EVT#&lt;event_id&gt;<br/>SK = META<br/>condição: attribute_not_exists(PK)"]
        e["Evento<br/>PK = DEV#&lt;developer_id&gt;<br/>SK = TS#&lt;timestamp UTC&gt;#&lt;event_id&gt;<br/>cost_micro_usd como inteiro"]
        r["Registro<br/>PK = DEVS<br/>SK = DEV#&lt;developer_id&gt;<br/>Update sem condição: idempotente"]
    end

    post --> tx
    g -->|"condição falhou =<br/>event_id repetido"| c409["409 Conflict<br/>nada é gravado"]
    e -->|"SK de largura fixa:<br/>ordem alfabética = ordem no tempo"| q1["GET events<br/>Query + ScanIndexForward=false"]
    e -->|"begins_with(SK, TS#2026-12-)"| q2["GET summary<br/>Query do mês, soma em memória"]
    r -->|"Query numa partição só,<br/>nunca Scan"| q3["GET overview<br/>lista a squad e resume mês a mês"]

    classDef box fill:#eef3fb,stroke:#003399,color:#101b33
    classDef store fill:#fff2e6,stroke:#ec7000,color:#101b33
    classDef warn fill:#ffe9e9,stroke:#b4232f,color:#101b33
    class post,q1,q2,q3 box
    class g,e,r store
    class c409 warn
```


### 5.1 Chaves

Uma tabela `ai-usage-events` (single-table), chaves genéricas `PK` (partition) e `SK` (sort), `PAY_PER_REQUEST`.

| Item | `PK` | `SK` | Para quê |
|---|---|---|---|
| Evento | `DEV#<developer_id>` | `TS#<timestamp UTC>#<event_id>` | Todas as consultas de uma pessoa |
| Trava | `EVT#<event_id>` | `META` | Idempotência: o 409 (§5.3) |
| Registro | `DEVS` | `DEV#<developer_id>` | Listar quem existe, sem `Scan` (§5.4) |

Atributos do evento: `event_id`, `developer_id`, `tool`, `quantity`, `cost_micro_usd` (inteiro) e `timestamp` (UTC, RFC 3339).

> **Decisão:** o timestamp no `SK` tem **largura fixa** (`2026-12-10T09:00:00.000000000Z`): sempre UTC e sempre
> 9 casas de nanossegundo. Assim a ordem alfabética do `SK` **é** a ordem cronológica. Com o RFC 3339 comum, que
> corta zeros, `…05Z` ficaria depois de `…05.5Z`. O `event_id` no final evita colisão de dois eventos no mesmo
> instante.

### 5.2 Como cada consulta do case é atendida, sem Scan

| Consulta | Operação |
|---|---|
| Gravar evento (409 se repetido) | `TransactWriteItems` com dois `Put` (`attribute_not_exists(PK)`) e um `Update` sem condição no registro |
| Eventos de um developer, mais recente primeiro | `Query PK = DEV#dev-123 AND begins_with(SK, "TS#")`, `ScanIndexForward=false`, `Limit = limit + 1` |
| Eventos de um developer num mês (resumo) | `Query PK = DEV#dev-123 AND begins_with(SK, "TS#2026-12-")`, paginando até o fim |
| Developer existe? (404 do resumo) | `Query PK = DEV#dev-123 AND begins_with(SK, "TS#")`, `Limit = 2` |
| Quem são todos os developers? (painel) | `Query PK = DEVS AND begins_with(SK, "DEV#")`, `Limit = limit + 1` |

### 5.3 Idempotência: por que um item-trava

A chave do evento contém developer e timestamp. Um `attribute_not_exists` só no item do evento **não** pega o
mesmo `event_id` reenviado com outro timestamp ou outro developer. O item `EVT#<id>` / `META` torna o `event_id` único
na tabela, e a transação garante **tudo ou nada**: se a trava já existe, o evento também não é gravado e o
resumo não conta duas vezes. A detecção lê `TransactionCanceledException.CancellationReasons` procurando
`ConditionalCheckFailed`.

### 5.4 Registro de developers: listar sem `Scan`

A modelagem acima responde muito bem "o que esta pessoa consumiu" e **não responde** "quem são todas as
pessoas" — para isso só haveria `Scan`, que lê a tabela inteira, custa por item lido e piora conforme a base
cresce. Num painel que abre todo dia, é o tipo de consulta que parece barata no case e aparece na fatura.

Por isso o terceiro item, `PK = DEVS` / `SK = DEV#<developer_id>`, escrito **na mesma transação** do evento:
não existe evento sem developer registrado.

> **Por que `Update` e não `Put` com `attribute_not_exists`.** Num `TransactWriteItems`, uma condição que falha
> cancela a transação **inteira**. Com `Put` condicional, o segundo evento de uma mesma pessoa seria recusado e
> viraria um **409 indevido** — o evento é novo, o developer é que não é. O `Update` sem condição é idempotente:
> escreve o mesmo valor por cima e nunca falha. O teste de contrato cobre exatamente esse caso, nas duas
> implementações.

**Ponto quente:** todos os registros caem na mesma partição. Para uma squad, ou uma área, é irrelevante — são
centenas de itens e uma escrita por developer novo. A partir de dezenas de milhares, a partição vira gargalo de
escrita e o caminho é dividir em baldes (`PK = DEVS#<hash(id) % n>`), listando com `n` `Query` em paralelo.
Está anotado no código e **não** implementado: seria complexidade sem um problema para resolver.

### 5.5 Paginação

O `next_token` é o `SK` do último item devolvido, em base64url. O `PK` **não** vai no token: ele é refeito a
partir do `{id}` da URL, então um token não serve para ler outro developer. Um token forjado é rejeitado com 400
antes de chegar ao banco.

O repositório pede **`limit + 1`** itens. Com `Limit = N` exato, o DynamoDB devolve `LastEvaluatedKey` mesmo
quando não sobra nada, e o cliente receberia um token que leva a uma página vazia. O item extra diz se há mesmo
outra página. O teste de contrato cobre esse caso e falha com o código antigo (§9).

### 5.6 Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| `pk = developer_id`, `sk = event_id` + GSI por timestamp | Índice extra: dobra o custo de escrita e a leitura no GSI é eventualmente consistente, para algo que a sort key composta já resolve |
| Partição por mês (`DEV#dev-123#2026-12`) | Resumo mais barato, mas "eventos mais recentes" passaria a atravessar várias partições |
| Contadores pré-agregados por mês | Resumo O(1), mas cada escrita teria de atualizar contadores, com mais risco de inconsistência. É a evolução se o volume por developer crescer (§13) |

---

## 6. Cálculo do resumo mensal

1. **Valida** `month` (`AAAA-MM`). Vazio usa o mês corrente **em UTC**.
2. **Busca** os eventos do mês com `begins_with(SK, "TS#2026-12-")`, seguindo `LastEvaluatedKey` até o fim, já que
   uma `Query` devolve no máximo 1 MB por chamada.
3. **Soma** numa função pura (`domain.Summarize`): contagem, quantidade e custo **por ferramenta**; no total, só contagem e custo. A quantidade nunca é somada entre ferramentas, porque as unidades são diferentes (ACUs, requisições, tokens).
4. **Soma custos em micro-USD** (`int64`, 1 USD = 1.000.000): a soma é exata, sem o `0.30000000000000004` do float. A conversão usa `math.Round(cost * 1e6)` (truncar faria 28.13 virar 28129999). No JSON o custo continua em dólares (`28.13`). A quantidade, que pode ser fracionária, é arredondada para 6 casas.
5. **Responde** sempre as três chaves em `by_tool` (`devin`, `copilot`, `bedrock`), mesmo zeradas, para o contrato ser estável, e `last_activity` com o evento mais recente do mês em UTC (`null` no mês vazio).

| Situação | Resposta |
|---|---|
| Developer com eventos no mês | 200 com os totais |
| Developer conhecido, mas sem eventos no mês | **200 com zeros** e `last_activity: null`: "não usou em outubro" é uma resposta válida |
| Developer sem nenhum evento | 404 |

---

## 7. Frontend

Uma tela com:
- campos de developer e mês, com atalhos para os sete developers do seed;
- formulário recolhível para registrar eventos (`POST /events`);
- resumo do mês com uma figura dominante (custo total, com média por evento) e duas de apoio (eventos e última
  atividade), em vez de três cards de mesmo peso;
- **previsão de fechamento do mês** junto do custo: o gasto até aqui projetado na proporção dos dias decorridos
  (`projection.ts`). Não há teto nem bloqueio — a tela informa e projeta, não restringe. A conta é uma regra de
  três, de propósito: qualquer coisa mais elaborada precisaria de histórico que a tela não carrega e seria
  difícil de justificar para quem lê o número. O valor sai arredondado ao centavo, porque é estimativa;
- quantidades sempre com a unidade da ferramenta (`ACUs`, `requisições`, `tokens`);
- tabela por ferramenta com barra de participação;
- histórico de eventos em páginas de 5, com **"Carregar mais eventos"** via `next_token` (5 por página para a
  paginação já aparecer com os dados do seed).

E um **seletor de perfil** no cabeçalho, com duas visões sobre a mesma API:

| Perfil | O que vê |
|---|---|
| Developer | Só o próprio consumo: resumo do mês, previsão de fechamento, quebra por ferramenta e histórico |
| Admin | A squad inteira em `GET /overview`: custo total, previsão, e uma linha por developer com custo, participação, eventos e previsão individual. Clicar num developer desce para a visão individual dele |

O painel do admin também exporta o que está na tela em **CSV** (separador `;` e BOM UTF-8, que é o que o Excel
em pt-BR espera; números com ponto decimal, para o Excel lê-los como número).

> **O seletor é um seletor, não um login.** Autenticação está fora do escopo do case, e um login falso daria a
> impressão de uma garantia que não existe. Quem decide o papel em produção é o token no gateway, não a tela.
> Onde a checagem entraria, em que camada, e por que no handler e não no service: **[docs/PAINEL-ADMIN.md §5](docs/PAINEL-ADMIN.md)**.

| Arquivo (`frontend/src/app/usage/`) | Papel |
|---|---|
| `usage.models.ts` | Interfaces que espelham exatamente o JSON da API (snake_case incluso) |
| `projection.ts` | Previsão de fechamento do mês; devolve `null` quando não há o que projetar (mês fechado, mês futuro, último dia, sem custo) |
| `usage-api.ts` | Service: único ponto de HTTP, tipado (`@Service`, o singleton do Angular 22) |
| `dashboard-state.ts` | União discriminada dos estados da tela, da paginação e do registro de evento |
| `usage-dashboard.*` | Container: filtros, atalhos, paginação e orquestração |
| `event-composer.ts` | Formulário de registro de evento |
| `summary-cards.ts`, `tool-table.ts`, `recent-events.ts` | Apresentação pura, recebem dados via `input()` |
| `squad-overview.ts` | Painel do admin: total da squad, previsão e a tabela por developer |
| `csv.ts` | Monta o CSV do painel (função pura, testada à parte do componente) |
| `format.ts` | Formatação (`Intl`, pt-BR, USD, percentual), fora dos templates |

| Decisão | Motivo |
|---|---|
| Estado como **união discriminada** (`idle \| loading \| empty \| error \| success`, com `loadMore` dentro do sucesso) | Impossível estar "carregando e com erro" ao mesmo tempo, e o TypeScript impede acessar `summary` fora do sucesso |
| **404 → estado vazio**, demais erros → estado de erro | Developer sem dados não é falha. Num 400, a tela mostra as mensagens que a API devolveu |
| Resumo e eventos em paralelo (`forkJoin`) | Uma busca nova cancela a anterior, para uma resposta atrasada não sobrescrever a atual |
| "Carregar mais" com `next_token` | Anexa a próxima página sem duplicar; se falhar, mostra o erro na própria lista sem perder o que já carregou |
| **CORS restrito, não proxy** | O frontend chama a API em `http://localhost:8080` (token `API_BASE_URL`, trocável no `app.config.ts`). A API libera só a origem `CORS_ALLOWED_ORIGIN` e responde o preflight `OPTIONS`; `*` é recusado no startup. A alternativa seria o nginx fazer proxy de `/api` (uma origem só, sem CORS): ficou de fora para a API ser consumível direto, como pedido |
| Cards e tabela seguem o mês; o histórico é de todos os meses | O título da tabela diz "(todos os meses)" para não confundir |
| Painel do admin **reaproveita** `projectMonthEnd` e os componentes existentes | A previsão da squad e a de uma pessoa são a mesma conta; duplicar daria dois números que podem divergir |
| Barra de participação proporcional ao **maior** consumo, não ao total | Com muita gente na lista, uma barra proporcional ao total ficaria invisível em todas as linhas |
| CSV gerado no navegador, não numa rota nova | O dado já veio da API; gerar aqui não custa rota nem consulta. Quando o export precisar do mês inteiro, e não da página carregada, ele vira `?format=csv` no handler |
| `ChangeDetectionStrategy.OnPush` explícito | Já é o padrão no Angular 22; declarado mesmo assim para seguir a regra do projeto e funcionar igual em versões anteriores |

---

## 8. Tratamento de erros

| Origem | Erro | HTTP | O cliente deve… |
|---|---|---|---|
| Validação (service) | `*ValidationError` com **todos** os `FieldError` | 400 | corrigir a requisição |
| Body (handler) | não é objeto JSON, sobra conteúdo, tipo errado | 400 | corrigir a requisição |
| Body (handler) | maior que 1 MiB | 413 | reduzir o payload |
| Domínio | `ErrDuplicate` | 409 | tratar como "já registrado" (seguro para retry) |
| Domínio | `ErrNotFound` | 404 | verificar o developer |
| Roteamento | rota ou método inexistente | 404 / 405 + `Allow` | corrigir a chamada |
| Infraestrutura | qualquer outro (ex.: DynamoDB fora) | 500, mensagem genérica | tentar depois. O detalhe vai só para o log |

O 409 torna o `POST /events` **seguro para retry**: um cliente que reenviar após timeout recebe 409, e o resumo
continua correto.

### Limites de entrada

`developer_id` aceita até **100 caracteres** e `quantity` até **1e12**; acima disso a resposta é 400, junto com os
demais erros. Não é preciosismo: a partition key é `DEV#<developer_id>` e o DynamoDB limita partition key a
**2048 bytes**, e o tipo `Number` vai no máximo até ~**9,99e125**. Sem esses tetos a validação deixava passar: no
teste local por `curl` a resposta foi 201. No DynamoDB real, pelos limites documentados, o esperado é o banco
recusar a escrita e a API responder 500, sem dizer ao cliente o que corrigir.

### Conflito de transação

Duas escritas simultâneas nos mesmos itens fazem o DynamoDB cancelar a transação com motivo
`TransactionConflict`. Isso não é erro de entrada nem duplicata, e o retryer padrão do SDK não repete esse código.
Por isso o `Save` repete a transação até 3 vezes, com espera crescente e respeitando o cancelamento do contexto.
Quando o motivo é `ConditionalCheckFailed` não há repetição: a trava `EVT#` já existe e a resposta é 409.

Esse retry passou a importar mais depois do item-registro de developers (§5.4): dois eventos simultâneos da
**mesma pessoa** gravam itens de evento diferentes, mas tocam o **mesmo** item de registro, que é exatamente a
situação em que o `TransactionConflict` aparece. O registro é um `Update` sem condição justamente para esse
encontro não virar um 409 indevido — ele é idempotente, escreve o mesmo valor por cima e nunca falha por
condição.

---

## 9. Estratégia de testes

| Camada | Arquivo | O que prova |
|---|---|---|
| Validação | `domain/event_test.go` | Cada regra isolada, limites (custo 0 válido, timestamp exatamente "agora" válido), `NaN`/`Inf`, teto de custo, **acúmulo dos 6 erros**, normalização (UUID minúsculo, UTC, trim), `-03:00` virando o mês em UTC e conversão exata para micro-USD (28.13 → 28130000) |
| Resumo | `domain/summary_test.go` | Totais e quebra por ferramenta, 0.1 + 0.2 = 0.3, 1 milhão de micro-transações somando exatamente US$ 1, `last_activity` em UTC, e o contrato JSON: `by_tool` objeto com as 3 chaves, `last_activity: null` no mês vazio e **sem** total de quantity |
| Configuração | `config/config_test.go` | Padrões, leitura do ambiente e todos os erros de configuração reportados juntos (`CORS_ALLOWED_ORIGIN=*` recusado) |
| Rotas HTTP | `handler/handler_test.go` | A pilha real (handler → service → Memory): 201/400/404/405/409/413, `/overview` (ordem, totais, mês corrente, paginação, `month`/`limit`/`next_token` inválidos), dois campos com tipo errado, ordem decrescente, `limit` padrão e máximo, paginação sem repetição, mês corrente, mês sem uso, `/health` 200/503, CORS (origem permitida, preflight, outra origem bloqueada), `X-Request-ID` (gerado, reaproveitado, recusado se inválido) e 500 sem vazar o erro interno |
| **Contrato do repositório** | `repository/contract_test.go` | O **mesmo** conjunto de casos contra Memory e DynamoDB (LocalStack): duplicado não grava nada, ordem, `next_token` com limite exato, páginas sem repetição, cursor forjado, fronteiras do mês em UTC, **8 escritas concorrentes** do mesmo `event_id` sob `-race` e o registro de developers (ordem alfabética, sem repetir no segundo evento da mesma pessoa, paginado) |
| Squad | `domain/squad_test.go` | Soma de custo e eventos, ordenação por custo decrescente, desempate pelo `developer_id` e lista vazia serializando como `[]` |
| Service Angular | `usage-api.spec.ts` | URL e parâmetros (com `HttpTestingController`), `next_token`, `POST /events`, propagação do 404 |
| Tela | `usage-dashboard.spec.ts` | O que renderiza em cada estado: inicial, carregando, sucesso, atalhos, paginação, vazio (404), erro (400 e 503 + "Tentar novamente") e mês sem uso |
| Registro de evento | `event-composer.spec.ts` | Envio do formulário e tratamento da resposta |
| Painel do admin | `admin-overview.spec.ts` | Não chama `/overview` antes de entrar no perfil; lista na ordem da API; developer sem consumo aparece marcado; troca de mês rebusca; clique desce para a visão individual; paginação soma os totais das páginas; erro com "Tentar novamente" |
| Exportação CSV | `csv.spec.ts` | BOM, separador `;`, ponto decimal, escape de aspas e separador no id, mês sem atividade e nome do arquivo |

**Sem mocks:** os testes de handler usam o repositório em memória, que é uma implementação real da interface.
Que ele se comporta como o DynamoDB é provado pelo teste de contrato, rodado contra os dois.

**`service` e `cmd/api` aparecem como "no test files", e é de propósito.** O `service` é orquestração: toda regra
que ele aplica (validação, resumo, limites de `limit` e `month`) está no `domain`, testada lá isoladamente, e o
caminho completo passando por ele é exercitado nos testes de handler, que sobem a pilha real. Um teste de service
com repositório falso só repetiria essas duas camadas e travaria refatoração. O `cmd/api` é composition root — o
que ele faz é ler configuração e ligar as peças, e isso o `config_test.go` e a subida do container no CI cobrem.

**Os testes detectam o bug que pretendem prevenir?** O teste de contrato foi rodado contra a versão **antiga**
do `dynamo.go`, que devolvia `next_token` mesmo sem próxima página, e **falhou** exatamente nesse caso. Com a
correção, passa. O smoke do CI também pegou um bug real: o script de init estava versionado sem permissão de
execução (commit feito no Windows), e o LocalStack o recusava em Linux.

---

## 10. Seed

`scripts/seed.sh` roda automaticamente no `docker compose up` (serviço `seed`), ou à mão com `./scripts/seed.sh`
(variável `API_URL` para outro endereço).

| Grupo | Conteúdo |
|---|---|
| 36 válidos | 7 developers e as 3 ferramentas, espalhados por 12 meses. Os perfis são diferentes de propósito: `dev-123` tem um evento por mês no ano inteiro, `dev-456` só nos últimos meses, `dev-789` só no mês corrente (no mês anterior ele demonstra o estado vazio: 200 zerado, `last_activity: null`) e `dev-901` nenhum no mês corrente, que é o espelho desse caso |
| 3 inválidos (400) | Ferramenta desconhecida; `quantity` 0 com custo negativo; UUID inválido + developer vazio + timestamp no futuro |
| 1 duplicado explícito (409) | Reenvio do `event_id` 1 com outro `developer_id` e `timestamp` para provar idempotência já na primeira execução |

- **Timestamps relativos à data de execução** (de horas a 50 dias atrás): nada cai no futuro, não importa quando o
  projeto for rodado.
- **Três eventos ficam presos ao mês corrente**, nunca antes de 00:00 UTC do dia 1: a tela abre com dados mesmo
  se o seed rodar no primeiro dia do mês.
- **`event_id` fixos:** rodar de novo devolve 409 e não duplica nada. O script sai com código ≠ 0 se algum status
  vier diferente do esperado.

---

## 11. Decisões sobre pontos que o case deixou em aberto

| Ponto | Decisão | Por quê |
|---|---|---|
| `limit` acima de 100 | **400**, sem reduzir em silêncio | Erro explícito é mais fácil de depurar que um resultado truncado sem aviso |
| Resumo de um mês sem eventos | 200 com zeros; 404 só se o developer não tiver **nenhum** evento | "Não usou neste mês" é uma resposta, não recurso inexistente |
| Fuso do mês | **UTC** | Uma única referência para API, chave do DynamoDB e seed. A tela mostra as horas no fuso local |
| Formato de `timestamp` | Perfil RFC 3339 do ISO-8601, com fuso obrigatório | Sem fuso, o mesmo texto é um instante diferente em cada servidor |
| Timestamp no futuro | Estrito, sem tolerância a relógio adiantado | Segue o enunciado. Uma tolerância de segundos seria uma evolução simples |
| `event_id` em maiúsculas | Normalizado para minúsculas | O mesmo UUID não pode escapar do 409 pela caixa |
| `quantity` fracionária | Aceita (`float64`) | ACUs do Devin e similares podem ser fracionárias |
| Ligação frontend ↔ API | CORS restrito a `CORS_ALLOWED_ORIGIN` | A API é consumida direto pelo navegador; a origem é explícita, nunca `*` |

---

## 12. Trade-offs assumidos

| Escolha | Ganho | Custo aceito |
|---|---|---|
| Transação com item-trava para o 409 | `event_id` único de verdade, tudo ou nada | Cada evento custa ~6× uma escrita simples: 3 itens (evento, trava e registro) × WCU dobrado de transação |
| Resumo calculado na leitura | Sempre consistente com os eventos, sem contadores para manter em sincronia | Lê todos os eventos do mês: cresce com o volume por developer |
| Custos em micro-USD (`int64`) | Somas exatas, inclusive de micro-transações | Teto de US$ 1 bilhão por evento (para a conversão não estourar `int64`); conversão na entrada e na saída |
| `limit + 1` na Query | `next_token` só quando há próxima página | Lê 1 item a mais por página |
| Repositório em memória nos testes | Testes rápidos, sem Docker | Precisa provar equivalência ao Dynamo: resolvido com o teste de contrato |
| LocalStack fixado em 3.8 | Build reprodutível | Não acompanha novidades do LocalStack automaticamente |

---

## 13. O que ficou faltando e como eu faria

| Item | Estado | Como eu faria |
|---|---|---|
| Resumo em volume alto | Lê todos os eventos do mês | Contadores por mês atualizados na mesma transação da escrita, ou DynamoDB Streams + agregação assíncrona |
| **Autenticação e autorização** | Inexistente. A tela tem um seletor de perfil (Developer/Admin), que é um seletor e não um login: hoje qualquer um que chame a API direto vê tudo | JWT do IdP corporativo validado no **API Gateway** (assinatura, emissor, audiência, expiração), e a **autorização na API**, num middleware do pacote `handler`: `requireSelfOrAdmin` compara a claim de identidade com o `{id}` do path e devolve **403** se diferirem; `requireAdmin` protege o `/overview`. No handler e não no service, porque a identidade chega por HTTP e o service não conhece HTTP — ele já recebe `developerID` como argumento e não mudaria em nada. O desenho completo, com o que eu **não** faria (`?role=admin`, header que o cliente preenche, lista de admins no frontend), 403 vs 404, os testes e a auditoria, está em **[docs/PAINEL-ADMIN.md §5](docs/PAINEL-ADMIN.md)** |
| URL da API no frontend | Valor padrão `http://localhost:8080` na fábrica do `API_BASE_URL` (trocável por provider, mas fixo no build) | Ler de configuração em tempo de execução: um `config.json` servido pelo nginx e buscado no bootstrap, ou substituição da variável na entrada do contêiner, para a mesma imagem servir qualquer ambiente |
| Agregado mensal da squad | **Feito**, mas com N+1: `GET /overview` faz uma `Query` para listar a página de developers e uma por developer para o mês. O `limit` limita o N, e nada fica guardado derivado | Item `PK=ORG#<mês>` atualizado com `ADD` na mesma transação do evento: o resumo vira uma `Query` só, de custo constante. A troca é assumir leitura derivada, então eu faria junto com uma rotina de reconciliação — e só quando o N+1 doer. **[docs/PAINEL-ADMIN.md §3](docs/PAINEL-ADMIN.md)** |
| Registro de developers em escala | **Feito** com uma partição só (`PK=DEVS`), que é ponto quente de escrita | A partir de dezenas de milhares de developers, dividir em baldes (`PK=DEVS#<hash % n>`) e listar com `n` `Query` em paralelo |
| Export do mês inteiro | O CSV exporta a página carregada, no navegador | `?format=csv` no próprio handler quando precisar do mês inteiro; e, para histórico, DynamoDB Streams → Firehose → S3 particionado, com Glue/Athena por cima, tirando a análise de cima da tabela operacional |
| Ingestão em lote | Um evento por requisição, uma transação cada | `POST /events` aceitando array, em transações de até 50 eventos (o teto de 100 itens dividido pela trava), com resultado por item: lote tudo-ou-nada faria um duplicado derrubar os demais |

### Roteiro sugerido para os 15 minutos da apresentação

| Tempo | Bloco | O que mostrar |
|---|---|---|
| ~2 min | Visão geral | Arquitetura em 3 camadas (`handler` → `service` → `repository`) + subida com `docker compose up --build` |
| ~5 min | Demonstração ao vivo | Abrir `:4200`, consultar `dev-123`/`dev-789`, trocar para o perfil **Admin** e mostrar a squad inteira vindo do mesmo backend, registrar novo evento (`POST /events`), testar `400` e `409` no `curl`/seed |
| ~5 min | Decisões técnicas | Chaves `PK`/`SK` (`TS#` em UTC com 9 casas) sem `Scan`, micro-USD, trava transacional do `409`, `limit + 1`, teste de contrato e estados com signals |
| ~3 min | Aprendizados e evoluções | O que foi novo (**Go**, DynamoDB, LocalStack e Angular), trade-offs e evoluções para produção (§12 e §13) |

---

## 14. Cobertura dos critérios do case

| Critério | Onde |
|---|---|
| `docker compose up` sobe tudo sem passo manual | §1, verificado no CI (job `smoke`) |
| API Go com os endpoints | §3 |
| 400 com todos os erros | §3, `domain/event.go`, `handler/decode.go` |
| Gravar e ler do DynamoDB (LocalStack) | §5, `repository/dynamo.go` |
| Ordem decrescente e resumo correto | §5.2, §6, testes em §9 |
| Frontend Angular consumindo a API | §7 |
| Testes de backend e frontend | §9 |
| **Diferenciais:** 409 por `event_id` | §5.3 |
| Paginação com `next_token` e "carregar mais" | §5.5, §7 |
| Logs JSON com `request_id` · graceful shutdown · multi-stage com `HEALTHCHECK` e usuário não-root | §4 |
| CI · Makefile · OpenAPI (`docs/openapi.yaml`) | §1 e `docs/openapi.yaml` |
| Testes de integração + concorrência com LocalStack | §9 (`contract_test.go`) |
| Configuração 12-factor validada no startup · CORS restrito · custos em micro-USD | §1, §6, §7 |
| **Além do pedido:** painel do admin (`GET /overview`) com previsão de fechamento e exportação CSV, listando sem `Scan` | §3, §5.4, §7 e [docs/PAINEL-ADMIN.md](docs/PAINEL-ADMIN.md) |

---

## 15. Uso de IA

Escrevi a especificação e travei as decisões de arquitetura antes do código, e configurei o repositório para a IA
(**Claude Code** e **Antigravity / Gemini**) operar dentro dessas regras: `CLAUDE.md`, skills por camada em
`.claude/skills/`, agente revisor em `.claude/agents/revisor.md` e um hook de formatação. A partir daí a IA foi
usada para resolver problemas específicos — implementar uma camada, cobrir um caso de teste, caçar divergências
entre código e especificação —, sempre com verificação executada antes de eu aceitar.

**[docs/IA.md](docs/IA.md)** traz a especificação estruturada, onde a IA foi aplicada problema a problema, o que eu
verifiquei, os problemas que a revisão encontrou (com a correção e o teste de cada um), as sugestões que descartei
e os limites que observei na ferramenta.
