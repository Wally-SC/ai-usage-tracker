# Painel da squad e visão da pessoa desenvolvedora

Duas telas, uma API. A pessoa desenvolvedora acompanha o próprio consumo; quem
administra vê a squad inteira. As duas bebem do mesmo backend — a diferença
está em **qual pergunta cada uma faz**, não em qual sistema cada uma usa.

Este documento registra o que está construído, por que está assim, e o que
ficou de fora de propósito — com o desenho de como eu faria cada parte que
falta, na estrutura que o projeto tem hoje.

---

## 1. O que está construído

| Peça | Onde |
| --- | --- |
| Item-registro de developers | `api/internal/repository/keys.go`, `dynamo.go` |
| `ListDevelopers` nos dois repositórios | `dynamo.go`, `memory.go`, coberto pelo teste de contrato |
| Caso de uso `SquadOverview` | `api/internal/service/service.go` |
| Agregação da squad (regra de domínio) | `api/internal/domain/squad.go` |
| `GET /overview` | `api/internal/handler/handler.go` |
| Tela do admin | `frontend/src/app/usage/squad-overview.ts` |
| Seletor de perfil | `frontend/src/app/usage/usage-dashboard.html` |
| Exportação CSV | `frontend/src/app/usage/csv.ts` |

O que **não** está construído, e é o assunto da seção 5: autenticação. O
seletor de perfil é um seletor, não um login.

---

## 2. O problema: listar sem `Scan`

A modelagem responde bem à pergunta "o que esta pessoa consumiu":

```
Evento:   PK = DEV#<developer_id>   SK = TS#<timestamp>#<event_id>
Trava:    PK = EVT#<event_id>       SK = META
```

Mas não responde à pergunta inversa — "quem são todas as pessoas?". Para isso
só haveria `Scan`, que lê a tabela inteira, custa por item lido e piora à
medida que a base cresce. Num painel que abre todo dia, é o tipo de consulta
que parece barata no case e aparece na fatura em produção.

### Solução: item-registro

Um terceiro tipo de item, numa partição conhecida:

```
Registro: PK = DEVS   SK = DEV#<developer_id>
```

Listar vira uma `Query` numa partição só. Ele é escrito **dentro da mesma
transação** que grava o evento, então não existe evento sem developer
registrado.

```go
registry := &types.Update{
    TableName: &d.table,
    Key: map[string]types.AttributeValue{
        attrPK: &types.AttributeValueMemberS{Value: registryPartition},
        attrSK: &types.AttributeValueMemberS{Value: registrySortKey(e.DeveloperID)},
    },
    UpdateExpression: aws.String("SET developer_id = :d"),
    ...
}
```

**É um `Update` sem condição, de propósito.** A tentação é usar um `Put` com
`attribute_not_exists` para "só criar se não existir". Mas num
`TransactWriteItems` uma condição que falha cancela a transação inteira: o
segundo evento de um mesmo developer seria recusado e viraria um **409
indevido** — o evento é novo, o developer é que não é. O `Update` é
idempotente: escreve por cima do mesmo valor e nunca falha.

**Ponto quente.** Todos os registros caem na mesma partição. Para uma squad, ou
mesmo para uma área inteira, isso é irrelevante — são centenas de itens e uma
escrita por developer novo. A partir de dezenas de milhares de developers, a
partição vira gargalo de escrita; aí o registro é dividido em baldes
(`PK = DEVS#<hash(id) % n>`) e a listagem vira `n` `Query` em paralelo. Está
anotado no código, não implementado: seria complexidade sem problema.

---

## 3. A rota nova

```
GET /overview?month=AAAA-MM&limit=&next_token=
```

Devolve o total da squad no mês e uma linha por developer, **já ordenada por
custo decrescente**, com o mesmo formato do resumo individual:

```json
{
  "month": "2026-12",
  "total_cost_usd": 30.98,
  "total_events": 15,
  "developers": [ { "developer_id": "dev-789", "total_cost_usd": 18.29, ... } ],
  "next_token": "ZGV2LTQ1Ng"
}
```

Duas decisões que valem explicar:

- **Developer registrado sem eventos no mês entra zerado**, em vez de sumir da
  lista. Quem olha o painel quer justamente saber que a pessoa existe e não
  consumiu — desaparecer da tela esconde essa informação.
- **Quantidade não é somada entre developers.** ACU, requisição e token não
  compartilham unidade; somar daria um número sem significado. Só custo e
  contagem de eventos somam. É a mesma regra do resumo individual.

### O custo do `/overview`, e quando ele deixa de servir

Hoje são **N+1 consultas**: uma `Query` para listar os developers da página e
uma `Query` de mês por developer. O `limit` (10 por padrão na tela) limita o
N de cada chamada, então o custo é previsível.

Para a ordem de grandeza de uma squad isso é aceitável, e tem uma vantagem
real: **nada fica guardado derivado**. O número sempre vem dos eventos, então
não existe o cenário de um agregado desatualizado contradizendo a tela
individual.

A partir de milhares de pessoas, o caminho é um agregado mensal:

```
PK = ORG#2026-12   SK = DEV#<developer_id>
```

atualizado com `ADD` na **mesma transação** da escrita do evento. Aí o resumo
da squad vira uma `Query` só, de custo constante. A troca é assumir leitura
derivada: se um `ADD` se perder, o painel mente até alguém reprocessar. Por
isso eu só faria quando o N+1 doesse de verdade — e com uma rotina de
reconciliação junto, não antes.

---

## 4. Onde cada coisa entra nas camadas

Nada novo foi inventado: cada peça entrou na camada que já existia.

- **`domain/squad.go`** — `SummarizeSquad` é função pura: soma e ordena. A
  ordenação por custo decrescente é regra de negócio ("quem mais consome
  aparece primeiro"), não detalhe de tela, então é testada aqui e a tela só
  renderiza na ordem que recebeu.
- **`service`** — orquestra: valida mês, `limit` e `next_token` acumulando
  todos os erros, lista, busca mês a mês, agrega. Não conhece DynamoDB.
- **`repository`** — a `Query` e o item-registro. A interface
  `EventRepository` ganhou `ListDevelopers`, e **as duas** implementações
  (Dynamo e memória) passam pelo mesmo teste de contrato, então a memória não
  pode divergir do banco.
- **`handler`** — traduz HTTP: querystring, status, JSON.

---

## 5. Papéis: o que existe hoje e como eu faria de verdade

**Hoje a tela tem um seletor de perfil — Developer / Admin — e nada mais.**

É deliberado, e é o ponto que eu quero deixar claro antes que alguém pergunte:
autenticação não faz parte do escopo do case, e um login falso seria pior do
que nenhum. Um campo de usuário e senha que aceita qualquer coisa dá a
impressão de uma garantia que não existe; um seletor é honesto sobre o que é.

Hoje, qualquer um que chame a API direto vê tudo. Abaixo, como eu fecharia
isso na estrutura que o projeto tem.

### Onde a identidade entra

**Não vem do cliente.** O cliente nunca diz quem ele é — ele apresenta um token
que outra coisa assinou.

Em produção a API fica atrás de um **API Gateway** que valida o JWT do IdP
corporativo (assinatura, emissor, audiência, expiração) e rejeita o que não
presta antes de chegar no Go. Isso tira da aplicação a parte que mais dá errado
quando é feita à mão: rotação de chave, cache de JWKS, relógio fora de hora.

O que chega no handler é um token já autenticado, com as claims:

```
sub / preferred_username  -> quem é
roles                     -> ai-usage.admin, quando for o caso
```

### Autenticação é do gateway; **autorização é da API**

Essa separação é o ponto. O gateway diz "este token é legítimo". Quem decide
*o que esse token pode ver* é a API — porque a regra ("só os próprios dados,
salvo admin") é regra do domínio, e porque uma chamada interna que
eventualmente contorne o gateway não pode virar acesso livre.

### Em que camada, concretamente

Um **middleware no pacote `handler`**, na mesma cadeia que já existe
(`request_id -> log -> CORS -> rotas`):

```go
mux.Handle("GET /developers/{id}/events",  requireSelfOrAdmin(h.listEvents))
mux.Handle("GET /developers/{id}/summary", requireSelfOrAdmin(h.summary))
mux.Handle("GET /overview",                requireAdmin(h.overview))
mux.Handle("POST /events",                 requireSelfOrAdmin(h.createEvent))
```

- `requireSelfOrAdmin` compara a claim de identidade com o `{id}` do path (e,
  no POST, com o `developer_id` do corpo). Diferente e sem a role de admin:
  **403**.
- `requireAdmin` exige a role. Sem ela: **403**.

**No handler, e não no service**, por um motivo simples: a identidade chega
por HTTP, e o service não conhece HTTP. O service já recebe `developerID` como
argumento — ele **não muda em nada**. Se um dia a autorização ficar mais rica
(por time, por centro de custo), aí sim eu colocaria um `Caller` no
`context.Context` e deixaria o service decidir, porque seria regra de negócio
e não de transporte. Hoje seria acoplamento à toa.

### 403 ou 404

Para developer pedindo dados de outro, eu uso **403**. Um 404 vazaria menos
(não confirma que o id existe), mas mentiria, e o 404 neste projeto já
significa "não existe". Se houvesse requisito explícito de privacidade — não
deixar nem descobrir quem são os ids —, aí a escolha certa seria 404 para
tudo que não for seu, justamente para impedir enumeração.

### O que eu **não** faria

- `?role=admin` na querystring.
- Um header `X-User-Id` que o cliente preenche.
- A lista de quem é admin no `environment.ts` do frontend.

Os três são a mesma coisa: confiar que o cliente pede com educação.

### O frontend depois disso

O seletor some. O Angular autentica com MSAL, lê as claims do token e mostra a
aba Admin só quando a role está lá. Isso é **conveniência de tela**, não
segurança: se alguém forçar a rota no navegador, a API responde 403 do mesmo
jeito. A tela esconde; a API recusa.

### Como eu testaria

Os testes de handler já sobem um `httptest.Server`. Eu acrescentaria uma
tabela de `(claims, rota, status esperado)` cobrindo: developer vendo o próprio
(200), developer vendo o de outro (403), developer no `/overview` (403), admin
em qualquer um (200), sem token (401). São os casos em que um erro passa
despercebido justamente por serem o caminho que ninguém exercita à mão.

### Auditoria

Toda leitura de admin sobre dados de outra pessoa vira linha de log com quem
pediu, de quem era o dado e qual rota. O `slog` já carrega `request_id`, então
é um campo a mais na mesma estrutura — não é peça nova.

---

## 6. A tela

Um número grande (custo da squad no mês) com a **previsão de fechamento**
embaixo, e uma tabela com uma linha por developer: custo, participação,
eventos e previsão individual.

Sem teto e sem alerta de estouro, porque não foi isso que se pediu: o que a
tela responde é "quanto está e quanto deve fechar", não "você passou do
limite". A previsão é a mesma função `projectMonthEnd` da tela individual —
proporção simples pelos dias decorridos, nula quando o mês já fechou ou ainda
não começou.

A barra de participação é proporcional ao **maior consumo**, não ao total: com
muita gente na lista, uma barra proporcional ao total ficaria invisível em
todas as linhas.

Clicar num developer desce para a visão individual dele. É o mesmo componente
de sempre — o painel não duplicou nenhuma tela.

---

## 7. Exportação dos dados

O botão **Exportar CSV** gera o arquivo no próprio navegador, a partir do que
já está carregado. Nenhuma rota nova, nenhuma consulta a mais.

Duas escolhas que parecem detalhe e não são:

- **Separador `;`**. O Excel em pt-BR usa vírgula como separador decimal e por
  isso lê CSV separado por ponto e vírgula. Com `,` o arquivo abre com tudo
  numa coluna só.
- **BOM UTF-8 no começo.** Sem ele, o Excel no Windows lê como Windows-1252 e
  "Previsão" vira "PrevisÃ£o".

Os números saem com ponto decimal, que é o que o Excel entende como número ao
importar — e não com a formatação de tela.

**Por que CSV e não XLSX ou XML.** XLSX precisaria de biblioteca no frontend ou
de uma rota nova gerando binário no backend, para entregar a mesma informação.
XML precisaria de um schema combinado com alguém que fosse consumi-lo, e não há
esse alguém. CSV abre no Excel, no Power BI, no pandas e no `COPY` de qualquer
banco.

**O ângulo que importa:** isso tira o dado de dentro da tela. Deixa de ser um
painel para ser fonte — o mesmo arquivo alimenta um relatório de rateio por
área, um histórico mensal, um modelo de previsão. É o primeiro passo de um
pipeline, não um botão de conveniência.

### Como eu evoluiria

1. **`?format=csv` na própria API.** Quando o export precisar do mês inteiro de
   todo mundo, e não só da página carregada, ele tem que sair do servidor: o
   handler negocia pelo parâmetro (ou pelo `Accept`), e o service não muda.
2. **DynamoDB Streams → Firehose → S3, particionado por mês.** Aí o dado
   histórico sai do DynamoDB, que é bom para ler por chave e caro para varrer,
   e vai para onde análise é barata. Glue cataloga, Athena consulta, Power BI
   lê do Athena. O painel continua servindo a leitura operacional e a análise
   deixa de competir com ele pela mesma tabela.

---

## 8. O que ficou de fora, de propósito, e como eu faria

| O que falta | Por que ficou fora | Como eu faria |
| --- | --- | --- |
| Autenticação e autorização | Fora do escopo do case; login falso é pior que nenhum | Seção 5 |
| Agregado `ORG#<mês>` | Resolveria um N+1 que ainda não dói | `ADD` na mesma transação do evento + rotina de reconciliação |
| Baldes no registro | Ponto quente só a partir de dezenas de milhares de developers | `PK = DEVS#<hash % n>` e `n` `Query` em paralelo |
| Export do mês inteiro pelo servidor | O export da página resolve a demanda atual | `?format=csv` no handler |
| Histórico fora do DynamoDB | Não há volume que justifique | Streams → Firehose → S3 → Glue/Athena |
| Remover developer do registro | Nada apaga evento hoje | Item com `active: false`, filtrado na listagem — nunca `Delete`, para não perder o histórico |
| Agrupar por time ou centro de custo | Não existe esse dado no evento | Campo novo no evento + item-registro por time; o `/overview` ganharia `?team=` |
| Alerta de estouro | Pedido explícito de não ter teto | EventBridge diário sobre o agregado, notificando por SNS |

---

## 9. Em que ordem eu faria

1. Item-registro na transação — sem ele nada mais é possível sem `Scan`. ✅
2. `ListDevelopers` nos dois repositórios, pelo teste de contrato. ✅
3. `SummarizeSquad` no domínio, com a ordenação testada. ✅
4. `GET /overview` com paginação. ✅
5. Tela do admin reaproveitando os componentes existentes. ✅
6. Exportação CSV. ✅
7. **Autenticação e autorização** — o próximo passo, e o único que eu não
   entregaria sem o IdP real na frente.
