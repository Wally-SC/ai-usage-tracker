# AI Usage Tracker — consumo de ferramentas de IA por pessoa desenvolvedora

[![CI](https://github.com/Wally-SC/ai-usage-tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/Wally-SC/ai-usage-tracker/actions/workflows/ci.yml)

Sistema que **recebe eventos de consumo** de Devin, GitHub Copilot e Amazon Bedrock, **valida, grava no DynamoDB**
e mostra, numa tela Angular, **quanto cada pessoa desenvolvedora consumiu no mês**.

> **Em uma frase:** uma API Go em três camadas (handler → service → repository) grava cada evento numa tabela
> DynamoDB cuja chave `DEV#<developer>` / `<timestamp>#<event_id>` atende **todas** as consultas com `Query` (sem
> `Scan`). Uma transação com item-trava garante que o mesmo `event_id` nunca é contado duas vezes.

| Componente | Tecnologia | Porta |
|---|---|---|
| API | Go 1.25, `net/http` da biblioteca padrão | 8080 |
| Banco | DynamoDB no LocalStack 3.8 | 4566 |
| Frontend | Angular 22 (standalone, signals), servido por nginx | 4200 |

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

Depois abra **http://localhost:4200** e escolha `alice`, `bruno` ou `carla` nos atalhos. **Não há passo manual:**

| Ordem | Serviço | O que faz |
|:-:|---|---|
| 1 | `localstack` | Sobe o DynamoDB local. `infra/localstack/init-dynamodb.sh` cria a tabela (idempotente). O healthcheck só fica verde quando a tabela existe |
| 2 | `api` | Sobe só depois do LocalStack saudável (`depends_on: service_healthy`) |
| 3 | `seed` | Espera o `/health` da API, envia os eventos de exemplo e encerra |
| 4 | `frontend` | nginx serve o Angular e encaminha `/api/*` para a API |

Verificado subindo do zero (`docker compose down -v && docker compose up --build`), e o CI faz o mesmo a cada push.

### Testes

```bash
cd api && go vet ./... && go test ./...      # backend: sem Docker, rápido
cd frontend && npx ng test                   # frontend (Vitest)

# Integração: o mesmo contrato do repositório contra o DynamoDB do LocalStack
docker compose up -d localstack
cd api && DYNAMODB_ENDPOINT=http://localhost:4566 go test -run TestDynamoContract ./internal/repository/
```

### Atalhos (Makefile)

| Comando | Faz |
|---|---|
| `make help` | Lista os comandos disponíveis |
| `make up` | Sobe tudo (`docker compose up --build`) |
| `make reset` | Derruba e apaga os dados, para subir do zero |
| `make test` | `gofmt`, `go vet`, `go test -race` e `ng test` |
| `make test-integration` | Roda o contrato do DynamoDB contra o LocalStack (`:4566`) |
| `make lint` | Verifica `gofmt`, `go vet` e build de produção do frontend |
| `make seed` | Roda o seed de novo contra a API local |
| `make logs` | Acompanha os logs JSON da API |

### Frontend em modo dev

```bash
docker compose up localstack api seed   # backend
cd frontend && npm start                # http://localhost:4200, com proxy /api -> :8080
```

### Variáveis de ambiente (API)

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `8080` | Porta HTTP |
| `TABLE_NAME` | `ai_usage_events` | Tabela do DynamoDB |
| `AWS_REGION` | `us-east-1` | Região do client |
| `DYNAMODB_ENDPOINT` | *(vazio)* | Endpoint customizado. Vazio usa a AWS real; no compose aponta para o LocalStack |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | — | No compose são `test`/`test` (o LocalStack aceita qualquer valor) |

### CI (GitHub Actions)

| Job | O que roda |
|---|---|
| `api` | `gofmt` (falha se algo não estiver formatado), `go vet`, `go test -race` |
| `openapi` | Valida YAML e presença das 4 rotas em `docs/openapi.yaml` |
| `frontend` | `npm ci`, `ng test`, `ng build` |
| `smoke` | `docker compose up` de verdade, espera o seed terminar com código 0, roda o **teste de contrato contra o LocalStack** e consulta `/health` e a listagem **pelo nginx** |

---

## 2. Demonstração rápida

Com o `docker compose up` rodando: um evento válido entra pela API e aparece na tela, e um inválido recebe 400.
O mesmo pode ser feito pela própria tela, no botão **"+ Registrar evento"**.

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
| Saúde | `GET /health` | 200 | 503 se a tabela não responde |

### Envelope de erro

Todo erro tem o mesmo formato, incluindo rota inexistente (404) e método errado (405, com header `Allow`):

```json
{"errors":[
  {"field":"event_id","message":"deve ser um UUID válido"},
  {"field":"tool","message":"deve ser devin, copilot ou bedrock"},
  {"field":"timestamp","message":"não pode estar no futuro"}
]}
```

### `POST /events`

```bash
curl -X POST localhost:8080/events -d '{
  "event_id": "11111111-1111-4111-8111-111111111111",
  "developer_id": "alice",
  "tool": "copilot",
  "quantity": 10,
  "cost_usd": 0.1,
  "timestamp": "2026-12-10T09:00:00Z"
}'
# 201 -> o evento normalizado
```

| Campo | Regra | Observação |
|---|---|---|
| `event_id` | UUID | Guardado em minúsculas: a mesma UUID em maiúsculas conta como duplicada |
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
{"items":[{"event_id":"…","developer_id":"alice","tool":"bedrock","quantity":1500,"cost_usd":0.2,
           "timestamp":"2026-12-11T09:00:00Z"}],
 "next_token":"MjAyNi0xMi0xMFQwOTow…"}
```

O `next_token` só aparece quando existe mesmo outra página (ver §5.4). Erros de `developer_id`, `limit` e
`next_token` vêm juntos numa única resposta.

### `GET /developers/{id}/summary`

Sem `month`, usa o mês corrente (UTC). Como o resumo é calculado: §6.

```json
{"developer_id":"alice","month":"2026-12","total_cost_usd":0.3,"total_events":2,
 "by_tool":{"bedrock":{"events":1,"quantity":1500,"cost_usd":0.2},
            "copilot":{"events":1,"quantity":10,"cost_usd":0.1},
            "devin":{"events":0,"quantity":0,"cost_usd":0}},
 "last_activity":"2026-12-11T09:00:00Z"}
```

Não existe total de `quantity`: cada ferramenta mede numa unidade (`devin` = ACUs, `copilot` = requisições,
`bedrock` = tokens), e somar unidades diferentes não tem significado. Num mês sem eventos, `last_activity` é `null`.

### `GET /health`

200 `{"status":"ok"}` quando a API consegue ler a tabela (`DescribeTable`, com timeout de 2 s); 503 caso
contrário. Ele consulta o banco de verdade, não responde 200 fixo.

---

## 4. Arquitetura

```mermaid
flowchart LR
    C["Navegador<br/>Angular :4200"] -->|/api/*| N["nginx<br/>proxy reverso"]
    S["curl / seed.sh"] --> H
    N --> H
    subgraph API ["API Go :8080"]
        H["handler<br/>HTTP ↔ JSON, status"] --> SV["service<br/>validação, resumo,<br/>erros de domínio"]
        SV --> R{{"Repository<br/>(interface no service)"}}
        R -.implementa.-> DY["repository.Dynamo"]
        R -.implementa.-> ME["repository.Memory<br/>(testes)"]
    end
    DY --> DB[("DynamoDB<br/>LocalStack :4566")]
```

```
api/
├── cmd/api/main.go              # Config por env, injeção de dependências, graceful shutdown
└── internal/
    ├── handler/
    │   ├── handler.go           # Rotas, erro de domínio -> status HTTP, 404/405 em JSON, logs
    │   └── decode.go            # Body campo a campo (um erro por campo com tipo errado)
    ├── service/
    │   ├── event.go             # Tipos, ValidateEvent (acumula todos os erros), erros sentinela
    │   ├── summary.go           # Summarize: função pura do cálculo do resumo
    │   └── service.go           # Casos de uso + interface Repository
    └── repository/
        ├── keys.go              # Formato das chaves pk/sk (compartilhado)
        ├── dynamo.go            # Implementação DynamoDB (Query, TransactWriteItems)
        ├── memory.go            # Implementação em memória, mesma semântica
        └── contract_test.go     # Um contrato, rodado contra as duas implementações
frontend/src/app/usage/          # Ver §7
infra/localstack/init-dynamodb.sh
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

Não-funcionais: **logs JSON** (`log/slog`) com método, rota, status e duração. Erros 500 saem completos no log
e genéricos para o cliente. Há **graceful shutdown**: no SIGTERM o servidor para de aceitar conexões e espera
as requisições em andamento por até 10 s. O **Docker é multi-stage**, com binário estático sobre
`distroless/static:nonroot`.

---

## 5. Modelagem do DynamoDB

### 5.1 Chaves

Uma tabela `ai_usage_events`, chaves genéricas `pk` (partition) e `sk` (sort), `PAY_PER_REQUEST`.

| Item | `pk` | `sk` | Para quê |
|---|---|---|---|
| Evento | `DEV#<developer_id>` | `<timestamp UTC>#<event_id>` | Todas as consultas |
| Trava de idempotência | `EVENT#<event_id>` | `EVENT#<event_id>` | Garantir `event_id` único na tabela inteira |

> **Decisão:** o timestamp no `sk` tem **largura fixa** (`2026-12-10T09:00:00.000000000Z`): sempre UTC e sempre
> 9 casas de nanossegundo. Assim a ordem alfabética do `sk` **é** a ordem cronológica. Com o RFC 3339 comum, que
> corta zeros, `…05Z` ficaria depois de `…05.5Z`. O `event_id` no final evita colisão de dois eventos no mesmo
> instante.

### 5.2 Como cada consulta do case é atendida, sem Scan

| Consulta | Operação |
|---|---|
| Gravar evento (409 se repetido) | `TransactWriteItems` com dois `Put`, ambos com `attribute_not_exists(pk)` |
| Eventos de um developer, mais recente primeiro | `Query pk = DEV#alice`, `ScanIndexForward=false`, `Limit = limit + 1` |
| Eventos de um developer num mês (resumo) | `Query pk = DEV#alice AND begins_with(sk, "2026-12")`, paginando até o fim |
| Developer existe? (404 do resumo) | `Query pk = DEV#alice`, `Limit = 2` |

### 5.3 Idempotência: por que um item-trava

A chave do evento contém developer e timestamp. Um `attribute_not_exists` só no item do evento **não** pega o
mesmo `event_id` reenviado com outro timestamp ou outro developer. O item `EVENT#<id>` torna o `event_id` único
na tabela, e a transação garante **tudo ou nada**: se a trava já existe, o evento também não é gravado e o
resumo não conta duas vezes. A detecção lê `TransactionCanceledException.CancellationReasons` procurando
`ConditionalCheckFailed`.

### 5.4 Paginação

O `next_token` é o `sk` do último item devolvido, em base64url. O `pk` **não** vai no token: ele é refeito a
partir do `{id}` da URL, então um token não serve para ler outro developer. Um token forjado é rejeitado com 400
antes de chegar ao banco.

O repositório pede **`limit + 1`** itens. Com `Limit = N` exato, o DynamoDB devolve `LastEvaluatedKey` mesmo
quando não sobra nada, e o cliente receberia um token que leva a uma página vazia. O item extra diz se há mesmo
outra página. O teste de contrato cobre esse caso e falha com o código antigo (§9).

### 5.5 Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| `pk = developer_id`, `sk = event_id` + GSI por timestamp | Índice extra: dobra o custo de escrita e a leitura no GSI é eventualmente consistente, para algo que a sort key composta já resolve |
| Partição por mês (`DEV#alice#2026-12`) | Resumo mais barato, mas "eventos mais recentes" passaria a atravessar várias partições |
| Contadores pré-agregados por mês | Resumo O(1), mas cada escrita teria de atualizar contadores, com mais risco de inconsistência. É a evolução se o volume por developer crescer (§13) |

---

## 6. Cálculo do resumo mensal

1. **Valida** `month` (`AAAA-MM`). Vazio usa o mês corrente **em UTC**.
2. **Busca** os eventos do mês com `begins_with(sk, "2026-12")`, seguindo `LastEvaluatedKey` até o fim, já que
   uma `Query` devolve no máximo 1 MB por chamada.
3. **Soma** numa função pura (`service.Summarize`): contagem, quantidade e custo **por ferramenta**; no total, só contagem e custo. A quantidade nunca é somada entre ferramentas, porque as unidades são diferentes (ACUs, requisições, tokens).
4. **Arredonda** quantidade e custo em 6 casas, para o resumo não mostrar `0.30000000000000004` (0.1 + 0.2 em float).
5. **Responde** sempre as três chaves em `by_tool` (`devin`, `copilot`, `bedrock`), mesmo zeradas, para o contrato ser estável, e `last_activity` com o evento mais recente do mês em UTC (`null` no mês vazio).

| Situação | Resposta |
|---|---|
| Developer com eventos no mês | 200 com os totais |
| Developer conhecido, mas sem eventos no mês | **200 com zeros** e `last_activity: null`: "não usou em outubro" é uma resposta válida |
| Developer sem nenhum evento | 404 |

---

## 7. Frontend

Uma tela com:
- campos de developer e mês, com atalhos para `alice`, `bruno` e `carla`;
- formulário recolhível para registrar eventos (`POST /events`);
- cards de custo total (com média por evento), eventos e última atividade do mês;
- quantidades sempre com a unidade da ferramenta (`ACUs`, `requisições`, `tokens`);
- tabela por ferramenta com barra de participação;
- histórico de eventos com **"Carregar mais eventos"** via `next_token`.

| Arquivo (`frontend/src/app/usage/`) | Papel |
|---|---|
| `usage.models.ts` | Interfaces que espelham exatamente o JSON da API (snake_case incluso) |
| `usage-api.ts` | Service: único ponto de HTTP, tipado (`@Service`, o singleton do Angular 22) |
| `dashboard-state.ts` | União discriminada dos estados da tela, da paginação e do registro de evento |
| `usage-dashboard.*` | Container: filtros, atalhos, paginação e orquestração |
| `event-composer.ts` | Formulário de registro de evento |
| `summary-cards.ts`, `tool-table.ts`, `recent-events.ts` | Apresentação pura, recebem dados via `input()` |
| `format.ts` | Formatação (`Intl`, pt-BR, USD, percentual), fora dos templates |

| Decisão | Motivo |
|---|---|
| Estado como **união discriminada** (`idle \| loading \| empty \| error \| success`, com `loadMore` dentro do sucesso) | Impossível estar "carregando e com erro" ao mesmo tempo, e o TypeScript impede acessar `summary` fora do sucesso |
| **404 → estado vazio**, demais erros → estado de erro | Developer sem dados não é falha. Num 400, a tela mostra as mensagens que a API devolveu |
| Resumo e eventos em paralelo (`forkJoin`) | Uma busca nova cancela a anterior, para uma resposta atrasada não sobrescrever a atual |
| "Carregar mais" com `next_token` | Anexa a próxima página sem duplicar; se falhar, mostra o erro na própria lista sem perder o que já carregou |
| **Proxy, não CORS** | O frontend chama `/api/...` em caminho relativo. No Docker quem encaminha é o nginx; no `ng serve`, o `proxy.conf.json`. A API não precisa conhecer a origem do frontend |
| Cards e tabela seguem o mês; o histórico é de todos os meses | O título da tabela diz "(todos os meses)" para não confundir |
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

---

## 9. Estratégia de testes

| Camada | Arquivo | O que prova |
|---|---|---|
| Validação | `service/event_test.go` | Cada regra isolada, limites (custo 0 válido, timestamp exatamente "agora" válido), **acúmulo dos 6 erros** e normalização (UUID minúsculo, UTC, trim) |
| Resumo | `service/summary_test.go` | Totais e quebra por ferramenta, 0.1 + 0.2 = 0.3, `last_activity` em UTC, e o contrato JSON: `by_tool` objeto com as 3 chaves, `last_activity: null` no mês vazio e **sem** total de quantity |
| HTTP ponta a ponta | `handler/handler_test.go` | A pilha real (handler → service → Memory): 201/400/404/405/409/413, dois campos com tipo errado, ordem decrescente, `limit` padrão e máximo, paginação sem repetição, mês corrente, mês sem uso, `/health` 200/503 |
| **Contrato do repositório** | `repository/contract_test.go` | O **mesmo** conjunto de casos contra Memory e DynamoDB (LocalStack): duplicado não grava nada, ordem, `next_token` com limite exato, páginas sem repetição, cursor forjado, fronteiras do mês em UTC e **8 escritas concorrentes** do mesmo `event_id` sob `-race` |
| Service Angular | `usage-api.spec.ts` | URL e parâmetros (com `HttpTestingController`), `next_token`, `POST /events`, propagação do 404 |
| Tela | `usage-dashboard.spec.ts` | O que renderiza em cada estado: inicial, carregando, sucesso, atalhos, paginação, vazio (404), erro (400 e 503 + "Tentar novamente") e mês sem uso |
| Registro de evento | `event-composer.spec.ts` | Envio do formulário e tratamento da resposta |

**Sem mocks:** os testes de handler usam o repositório em memória, que é uma implementação real da interface.
Que ele se comporta como o DynamoDB é provado pelo teste de contrato, rodado contra os dois.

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
| 21 válidos | 3 developers (`alice`, `bruno`, `carla`), as 3 ferramentas, mês corrente e anterior |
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
| Resumo de um mês sem eventos | 200 com zeros; 404 só se o developer não tem **nenhum** evento | "Não usou neste mês" é uma resposta, não recurso inexistente |
| Fuso do mês | **UTC** | Uma única referência para API, chave do DynamoDB e seed. A tela mostra as horas no fuso local |
| Formato de `timestamp` | Perfil RFC 3339 do ISO-8601, com fuso obrigatório | Sem fuso, o mesmo texto é um instante diferente em cada servidor |
| Timestamp no futuro | Estrito, sem tolerância a relógio adiantado | Segue o enunciado. Uma tolerância de segundos seria uma evolução simples |
| `event_id` em maiúsculas | Normalizado para minúsculas | A mesma UUID não pode escapar do 409 pela caixa |
| `quantity` fracionária | Aceita (`float64`) | ACUs do Devin e similares podem ser fracionárias |
| Ligação frontend ↔ API | Proxy (nginx / `ng serve`), sem CORS | Uma origem só, a API fica simples |

---

## 12. Trade-offs assumidos

| Escolha | Ganho | Custo aceito |
|---|---|---|
| Transação com item-trava para o 409 | `event_id` único de verdade, tudo ou nada | Cada evento custa ~4× uma escrita simples (2 itens × WCU dobrado de transação) |
| Resumo calculado na leitura | Sempre consistente com os eventos, sem contadores para manter em sincronia | Lê todos os eventos do mês: cresce com o volume por developer |
| Float arredondado em 6 casas | Simples, e o JSON continua número | Não é aritmética decimal exata. Para faturamento real, centavos inteiros ou decimal |
| `limit + 1` na Query | `next_token` só quando há próxima página | Lê 1 item a mais por página |
| Repositório em memória nos testes | Testes rápidos, sem Docker | Precisa provar equivalência ao Dynamo: resolvido com o teste de contrato |
| LocalStack fixado em 3.8 | Build reprodutível | Não acompanha novidades do LocalStack automaticamente |

---

## 13. O que ficou faltando e como eu faria

| Item | Estado | Como eu faria |
|---|---|---|
| `developer_id` com `/` pelo nginx | O `proxy_pass` com URI repassa o caminho já decodificado, e `%2F` vira `/`. Direto na API (:8080) funciona | Restringir os caracteres de `developer_id` na validação, ou `rewrite` no nginx repassando a URI original |
| Resumo em volume alto | Lê todos os eventos do mês | Contadores por mês atualizados na mesma transação da escrita, ou DynamoDB Streams + agregação assíncrona |
| Autenticação | Inexistente | Token no gateway; o `developer_id` viria do token, não do corpo |
| Valores monetários | `float64` arredondado | Micro-dólares inteiros (`int64`) de ponta a ponta |

### Roteiro sugerido para os 15 minutos da apresentação

| Tempo | Bloco | O que mostrar |
|---|---|---|
| ~2 min | Visão geral | Arquitetura em 3 camadas (`handler` → `service` → `repository`) + subida com `docker compose up --build` |
| ~5 min | Demonstração ao vivo | Abrir `:4200`, consultar `alice`/`bruno`, registrar novo evento (`POST /events`), testar `400` e `409` no `curl`/seed |
| ~5 min | Decisões técnicas | Chaves `pk`/`sk` em UTC com 9 casas sem `Scan`, trava transacional do `409`, `limit + 1`, teste de contrato e estados com signals |
| ~3 min | Aprendizados e evoluções | O que foi novo (DynamoDB/Angular/LocalStack), trade-offs e evoluções para produção (§12 e §13) |

---

## 14. Cobertura dos critérios do case

| Critério | Onde |
|---|---|
| `docker compose up` sobe tudo sem passo manual | §1, verificado no CI (job `smoke`) |
| API Go com os endpoints | §3 |
| 400 com todos os erros | §3, `service/event.go`, `handler/decode.go` |
| Gravar e ler do DynamoDB (LocalStack) | §5, `repository/dynamo.go` |
| Ordem decrescente e resumo correto | §5.2, §6, testes em §9 |
| Frontend Angular consumindo a API | §7 |
| Testes de backend e frontend | §9 |
| **Diferenciais:** 409 por `event_id` | §5.3 |
| Paginação com `next_token` e "carregar mais" | §5.4, §7 |
| Logs JSON · graceful shutdown · multi-stage | §4 |
| CI · Makefile · OpenAPI (`docs/openapi.yaml`) | §1 e `docs/openapi.yaml` |
| Testes de integração + concorrência com LocalStack | §9 (`contract_test.go`) |

---

## 15. Uso de IA

O desenvolvimento foi feito com apoio de IA (**Claude Code** e **Antigravity / Gemini**), guiado por regras de projeto (`CLAUDE.md`), skills
(`.claude/skills/`) e um agente revisor (`.claude/agents/revisor.md`). Os prompts principais, as sugestões
modificadas ou descartadas e os erros encontrados nas respostas da IA estão em
**[docs/IA.md](docs/IA.md)**.
