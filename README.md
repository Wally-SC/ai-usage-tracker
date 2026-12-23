# AI Usage Tracker

[![CI](https://github.com/Wally-SC/ai-usage-tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/Wally-SC/ai-usage-tracker/actions/workflows/ci.yml)

Registra o consumo de ferramentas de IA (Devin, Copilot, Bedrock) por pessoa desenvolvedora e expõe consultas de histórico e resumo mensal.

- **API:** Go 1.25 (`net/http` da stdlib), porta 8080
- **Banco:** DynamoDB no LocalStack, porta 4566
- **Frontend:** Angular 22 (standalone, signals, zoneless), porta 4200

## Como rodar

```bash
docker compose up --build
```

Depois abra **http://localhost:4200** e busque por `alice`, `bruno` ou `carla`.

Não há passo manual. A ordem de subida é:
1. O LocalStack sobe e `infra/localstack/init-dynamodb.sh` cria a tabela (idempotente). O healthcheck só fica verde quando a tabela existe.
2. A API sobe depois disso (`depends_on: service_healthy`).
3. O serviço `seed` espera o `/health` da API, envia os eventos de exemplo e sai.
4. O frontend (nginx) serve a aplicação e encaminha `/api/*` para a API.

Verificado subindo do zero com `docker compose down -v && docker compose up --build`.

### Testes

```bash
cd api && go test ./... && go vet ./...     # backend
cd frontend && npx ng test                  # frontend (Vitest)
```

Os testes do backend não precisam de Docker: rodam a pilha real (handler → service) sobre um repositório em memória. Que o repositório em memória se comporta como o DynamoDB é garantido por um **teste de contrato** (`internal/repository/contract_test.go`): o mesmo conjunto de casos roda contra as duas implementações. Contra o DynamoDB ele só roda com um endpoint definido:

```bash
docker compose up -d localstack
cd api && DYNAMODB_ENDPOINT=http://localhost:4566 go test -run TestDynamoContract ./internal/repository/
```

No CI ele roda sempre, no job `smoke`.

### Atalhos (Makefile)

`make up`, `make reset` (apaga os dados), `make test`, `make seed`, `make logs`.

### CI

O GitHub Actions (`.github/workflows/ci.yml`) roda a cada push em três jobs:
- **api:** `gofmt`, `go vet` e `go test`.
- **frontend:** `ng test` e `ng build`.
- **smoke:** sobe o `docker compose` de verdade, espera o seed terminar com sucesso e consulta `/health` e a listagem pelo nginx do frontend.

O smoke já pegou um bug real: o script de init estava versionado sem permissão de execução (feito no Windows) e o LocalStack o recusava em Linux.

### Frontend em modo dev

```bash
docker compose up localstack api seed   # backend
cd frontend && npm start                # http://localhost:4200, com proxy /api -> :8080
```

### Configuração (variáveis de ambiente)

| Variável | Padrão | Uso |
|---|---|---|
| `PORT` | `8080` | Porta HTTP da API |
| `TABLE_NAME` | `ai_usage_events` | Tabela do DynamoDB |
| `AWS_REGION` | `us-east-1` | Região do client |
| `DYNAMODB_ENDPOINT` | *(vazio)* | Endpoint customizado. Vazio usa a AWS real; no compose aponta para o LocalStack |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | — | No compose são `test`/`test` (o LocalStack aceita qualquer valor) |

## API

Todo erro usa o mesmo formato: `{"errors":[{"field":"...","message":"..."}]}`. Isso inclui rota inexistente (404), método errado (405, com header `Allow`) e body acima de 1 MiB (413).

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
```

| Status | Quando |
|---|---|
| 201 | Evento gravado. O corpo é o evento normalizado |
| 400 | Entrada inválida. Lista **todos** os erros, não só o primeiro |
| 409 | `event_id` já registrado, mesmo que com outro developer ou timestamp |

Regras de validação:
- `event_id`: UUID. É guardado em minúsculas, então a mesma UUID em maiúsculas conta como duplicada.
- `developer_id`: obrigatório. Espaços nas pontas são removidos. As consultas aplicam a mesma regra: `GET /developers/%20alice/events` encontra `alice`.
- `tool`: `devin`, `copilot` ou `bedrock`.
- `quantity`: maior que 0.
- `cost_usd`: maior ou igual a 0. Os dois campos numéricos são obrigatórios: ausente (ou `null`) é diferente de zero.
- `timestamp`: ISO-8601 com fuso (perfil RFC 3339), sem estar no futuro. É guardado em UTC.

O body é decodificado campo a campo: cada campo com tipo errado (ex.: `"quantity": "dez"`) gera o seu próprio erro, junto com os erros de regra dos outros campos. Decodificar direto na struct não serviria: o `encoding/json` reporta só o primeiro erro de tipo e deixa o campo numérico valendo 0, que passaria em `cost_usd >= 0`. Body que não é um objeto JSON, ou com conteúdo depois do objeto, responde 400 com `field: "body"`.

Exemplo de 400:

```json
{"errors":[
  {"field":"event_id","message":"deve ser um UUID válido"},
  {"field":"tool","message":"deve ser devin, copilot ou bedrock"},
  {"field":"timestamp","message":"não pode estar no futuro"}
]}
```

### `GET /developers/{id}/events?limit=20&next_token=...`

Lista do mais recente para o mais antigo. `limit` tem padrão 20 e precisa estar entre 1 e 100; fora disso a resposta é 400, sem ajuste silencioso. Quando há mais páginas, a resposta traz um `next_token` opaco para passar na próxima chamada. O token só vem quando existe mesmo outra página: o repositório pede `limit + 1` itens ao DynamoDB, porque com `Limit = N` exato o Dynamo devolve `LastEvaluatedKey` mesmo sem sobrar nada.

```json
{"events":[{"event_id":"...","tool":"bedrock","timestamp":"2026-12-11T09:00:00Z", "...": "..."}],
 "next_token":"MjAyNi0xMi0xMFQwOTow..."}
```

Respostas: 404 se o developer não tem nenhum evento; 400 se `developer_id` (só espaços), `limit` ou `next_token` forem inválidos (os erros vêm juntos).

### `GET /developers/{id}/summary?month=2026-12`

Totais do mês e a quebra por ferramenta. Sem `month`, usa o mês corrente. Os meses são contados em UTC. As três ferramentas sempre aparecem em `by_tool`, mesmo zeradas, para o contrato ser estável.

```json
{"developer_id":"alice","month":"2026-12","total_events":2,"total_quantity":1510,"total_cost_usd":0.3,
 "by_tool":[{"tool":"devin","events":0,"quantity":0,"cost_usd":0},
            {"tool":"copilot","events":1,"quantity":10,"cost_usd":0.1},
            {"tool":"bedrock","events":1,"quantity":1500,"cost_usd":0.2}]}
```

Respostas: 400 para `month` fora do formato `AAAA-MM`; 404 só se o developer não tem nenhum evento. Um developer conhecido sem uso no mês recebe 200 com zeros: "não usou em outubro" é uma resposta válida, não um recurso inexistente.

### `GET /health`

200 `{"status":"ok"}` quando a API acessa a tabela (`DescribeTable`); 503 caso contrário.

## Modelagem do DynamoDB

Uma tabela `ai_usage_events`, chaves genéricas `pk` (partition) e `sk` (sort), `PAY_PER_REQUEST`.

| Item | `pk` | `sk` |
|---|---|---|
| Evento | `DEV#<developer_id>` | `<timestamp UTC>#<event_id>` |
| Trava de idempotência | `EVENT#<event_id>` | `EVENT#<event_id>` |

O timestamp no `sk` tem largura fixa (`2026-12-10T09:00:00.000000000Z`): sempre 9 casas de nanossegundo e sempre em UTC. Assim a ordem alfabética é a ordem cronológica. Com o RFC 3339 comum, que corta zeros, `…05Z` ficaria depois de `…05.5Z`. O `event_id` no fim evita colisão de dois eventos no mesmo instante.

### Como cada consulta é atendida, sem Scan

| Consulta | Operação |
|---|---|
| Gravar com 409 em duplicado | `TransactWriteItems` com dois `Put`, ambos com `attribute_not_exists(pk)` |
| Eventos do developer, mais recente primeiro | `Query pk = DEV#alice`, `ScanIndexForward=false`, `Limit` |
| Resumo do mês | `Query pk = DEV#alice AND begins_with(sk, "2026-12")`, paginando até o fim |
| Developer existe? (para o 404 do resumo) | `Query pk = DEV#alice`, `Limit=1` |

### Por que a trava de idempotência

Como a chave do evento contém developer e timestamp, um `attribute_not_exists` só no item do evento não pega o mesmo `event_id` enviado com outro timestamp. O item-trava `EVENT#<id>` torna o `event_id` único na tabela inteira, e a transação garante que ou os dois itens são gravados, ou nenhum é. Testado contra o LocalStack: o duplicado responde 409 e nenhum item do segundo developer fica gravado.

**Custo:** uma transação consome o dobro de WCU por item, e são dois itens. Cada evento custa cerca de 4× uma escrita simples. Para este volume isso é aceitável em troca da garantia.

### Paginação

O `next_token` é o `sk` do último item (`LastEvaluatedKey`) em base64url. O `pk` não vai no token: é refeito a partir do `{id}` da URL, então um token não serve para ler outro developer. Um token forjado é rejeitado com 400 antes de chegar ao banco.

### Alternativas consideradas

- **`pk = developer_id`, `sk = event_id` + GSI por timestamp:** exige um índice extra (custo de escrita dobrado e leitura eventualmente consistente) para algo que a sort key composta já resolve.
- **Partição por mês (`DEV#alice#2026-12`):** deixa o resumo mais barato, mas a listagem "mais recentes" passaria a atravessar várias partições. Não compensa no volume do case.
- **Agregados pré-calculados (contadores por mês):** o resumo ficaria O(1), mas cada escrita teria de atualizar contadores, com mais risco de inconsistência. Fica como evolução se o volume por developer crescer muito.

## Decisões

- **Camadas:** o `handler` só traduz HTTP. O `service` concentra validação, resumo e erros de domínio (`ErrNotFound`, `ErrDuplicate`) e declara a interface `Repository` de que precisa. O `repository` isola o DynamoDB. O service não importa o aws-sdk.
- **Repositório em memória:** é uma segunda implementação de `Repository`, com a mesma semântica (ordem, cursor, duplicidade, filtro do mês), garantida pelo teste de contrato. Os testes usam ela em vez de mocks.
- **Relógio injetado:** `service.New(repo, time.Now)`. Os testes fixam "agora" para testar "timestamp no futuro" e "mês corrente" de forma determinística.
- **Somas com float arredondadas em 6 casas**, para o resumo não mostrar `0.30000000000000004`.
- **Logs JSON** (`log/slog`) com método, rota, status e duração. Erros 500 vão completos para o log e genéricos para o cliente.
- **Graceful shutdown:** no SIGTERM o servidor para de aceitar conexões e espera as requisições em andamento por até 10 s.
- **Docker multi-stage:** binário estático sobre `distroless/static:nonroot`.
- **LocalStack fixado em `3.8`** para o build ser reprodutível.

## Seed

`scripts/seed.sh` roda automaticamente no `docker compose up` (serviço `seed`). Também pode ser rodado à mão:

```bash
./scripts/seed.sh                          # API em localhost:8080
API_URL=http://outra:8080 ./scripts/seed.sh
```

- **21 eventos válidos:** 3 developers (`alice`, `bruno`, `carla`), as 3 ferramentas, no mês corrente e no anterior.
- **3 eventos inválidos**, que devem voltar 400: ferramenta desconhecida; `quantity` zero com custo negativo; UUID inválido + developer vazio + timestamp no futuro.

Os timestamps são **relativos à data de execução** (de horas a 50 dias atrás), então nada cai no futuro. Três eventos, um por developer, ficam presos ao mês corrente: ficam algumas horas atrás, mas nunca antes de 00:00 UTC do dia 1. Assim o mês corrente tem dados mesmo se o seed rodar no primeiro dia do mês. Os `event_id` são fixos: rodar de novo devolve 409 e não duplica nada. O script termina com código ≠ 0 se algum status vier diferente do esperado.

## Frontend

Uma tela: campos de developer e mês (com atalhos rápidos para `alice`, `bruno` e `carla`), formulário colapsável para registrar novos eventos (`POST /events`), cards de resumo com média por evento, tabela por ferramenta com barra de participação e histórico de eventos paginado via `next_token`. Cards e tabela respeitam o mês escolhido; os últimos eventos são de todos os meses, e a tela diz isso no título da tabela.

| Arquivo (`src/app/usage/`) | Papel |
|---|---|
| `usage.models.ts` | Interfaces que espelham o JSON da API, em snake_case |
| `usage-api.ts` | Único ponto de HTTP, tipado (`@Service`, o singleton do Angular 22) |
| `dashboard-state.ts` | União discriminada dos estados da tela, paginação e registro de evento |
| `usage-dashboard.*` | Container: filtros, atalhos rápidos, paginação e orquestração |
| `event-composer.ts` | Formulário colapsável para envio de novos eventos (`POST /events`) |
| `summary-cards.ts`, `tool-table.ts`, `recent-events.ts` | Apresentação pura, recebem dados via `input()`, com `ChangeDetectionStrategy.OnPush` |
| `format.ts` | Formatação (`Intl`, pt-BR, USD, percentual), fora dos templates |

Decisões:
- **O estado é uma união discriminada**, não vários booleanos: `idle | loading | empty | error | success` (com `loadMore` tipado dentro do sucesso e `SubmitEventState` no formulário de registro). O template trata cada caso, e o TypeScript impede acessar `summary` fora do sucesso.
- **404 vira estado vazio** ("nenhum evento para X"). Os outros erros viram estado de erro; num 400, a tela mostra as mensagens que a API devolveu. Um mês sem uso de um developer conhecido mostra os cards zerados e a mensagem "Nenhum uso registrado neste mês".
- **Resumo e eventos são buscados em paralelo** (`forkJoin`). Uma busca nova cancela a anterior, para uma resposta atrasada não sobrescrever a atual.
- **Paginação real com `next_token`:** o botão "Carregar mais eventos" aparece quando a API devolve `next_token`, anexa novos itens sem duplicar e exibe erro inline se falhar.
- **Sem CORS:** o frontend chama `/api/...` em caminho relativo. No Docker quem encaminha é o nginx; no `ng serve`, o `proxy.conf.json`.
- **OnPush explícito** em todos os componentes (compatível com Angular 17+ e alinhado às regras da skill `angular-estados`).
- **Testes (Vitest):** o service é testado com `HttpTestingController` (URL, parâmetros, `next_token`, `POST /events` e propagação do 404). Os componentes são testados pelo que renderizam em cada estado: inicial, carregando, sucesso, atalhos, paginação, registro de evento, vazio (404), erro (400) e mês sem uso.

## O que faltou / próximos passos

- Um `developer_id` com `/` não funciona pelo nginx: o `proxy_pass` com URI repassa o caminho já decodificado, e o `%2F` vira `/`. A API direta (porta 8080) funciona. A correção seria restringir os caracteres de `developer_id` ou usar `rewrite` no nginx.
- Sem especificação OpenAPI (diferencial opcional).

## Como a IA foi usada

Desenvolvido com **Claude Code**, guiado pelas regras em `CLAUDE.md` e pelas skills de `.claude/skills/`:
- Documentação atual do aws-sdk-go-v2 consultada via Context7 antes de escrever o repositório, em vez de gerar a API de memória.
- Cada decisão de modelagem e de camadas foi explicada antes da implementação, para revisão humana.
- Testes e `go vet` rodando a cada bloco; endpoints conferidos com curl contra o LocalStack.

*(completar ao final com o que foi aceito, rejeitado ou corrigido)*
