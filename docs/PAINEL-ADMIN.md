# Painel da squad e visão da pessoa desenvolvedora

> **Status: desenho, não implementado.** Está fora do escopo do case, que pede quatro rotas e uma tela.
> Escrevi aqui como eu faria na estrutura que já existe, porque a decisão interessante não é a tela: é que
> **a modelagem de hoje não consegue listar developers**, e resolver isso sem `Scan` muda a escrita.

A previsão de fechamento do mês, essa sim, já está implementada (`frontend/src/app/usage/projection.ts`).

---

## 1. O que existe hoje

| Peça | Estado |
|---|---|
| `POST /events`, `GET /developers/{id}/events`, `GET /developers/{id}/summary`, `GET /health` | Prontas |
| Tabela única, `PK = DEV#<developer_id>`, `SK = TS#<timestamp>#<event_id>`, trava `EVT#<id>` | Pronta |
| Previsão de fechamento do mês | Pronta, calculada no frontend |
| Listar quem são os developers | **Não existe** |
| Papéis (admin × pessoa desenvolvedora) | **Não existe** |

As três consultas do case sempre partem de um `developer_id` conhecido. O painel da squad precisa da pergunta
inversa — *quem são todos* —, e é por isso que ele não é só uma tela nova.

---

## 2. O problema: listar sem `Scan`

Com `PK = DEV#<developer_id>`, cada pessoa vive na sua própria partição. Não há chave que agrupe todas, então
a única forma de descobri-las com o modelo atual seria um `Scan` na tabela inteira — exatamente o que o projeto
evita, e por bons motivos: custo proporcional ao tamanho da tabela, não ao resultado, e latência que cresce para
sempre.

### Solução: item-registro

Na mesma `TransactWriteItems` que grava o evento, gravar um terceiro item:

```
PK = DEVS
SK = DEV#<developer_id>
ConditionExpression: attribute_not_exists(PK)
```

A condição faz o registro acontecer **uma vez por developer**: da segunda vez em diante a condição falha.

Só que uma condição que falha cancela a transação inteira, e hoje o `Save` traduz `ConditionalCheckFailed` em
`409`. Então o registro não pode ir junto do evento: um segundo evento do mesmo developer viraria 409 indevido.
Duas saídas, e eu ficaria com a segunda:

1. **Transação separada.** Um `PutItem` condicional, antes ou depois da transação do evento, cujo
   `ConditionalCheckFailed` é esperado e ignorado. Simples, mas é uma escrita a mais em todo evento.
2. **`Update` idempotente em vez de `Put` condicional.** Um `UpdateItem` sem condição, que só escreve
   `last_seen`, pode entrar na mesma transação: ele nunca falha, e grava o mesmo item quantas vezes vier. O custo
   é o mesmo de um `Put`, a transação continua de 3 itens (o teto é 100) e o `Save` não precisa distinguir
   motivo nenhum de cancelamento.

Com isso, `Query` em `PK = DEVS` devolve todos os developers, numa partição só, sem `Scan`.

**O limite dessa escolha, que eu diria antes de me perguntarem:** uma partição só é um ponto quente. Para
centenas de developers é irrelevante; para dezenas de milhares, a partição estoura os 3.000 RCU de leitura e o
`Query` passa de 1 MB. Aí o registro vira `PK = DEVS#<bucket>`, com `bucket = crc32(developer_id) % 16`, e a
listagem são 16 `Query` em paralelo. É a mesma ideia, com uma linha a mais.

---

## 3. As rotas novas

| Rota | O que devolve | Como lê |
|---|---|---|
| `GET /developers?limit=&next_token=` | Os developers conhecidos, paginados | 1 `Query` em `PK = DEVS` |
| `GET /overview?month=YYYY-MM` | Total da squad e uma linha por developer | ver abaixo |

O `limit` e o `next_token` seguem a mesma semântica de `GET /developers/{id}/events`: padrão 20, máximo 100,
cursor opaco, `limit` fora da faixa é `400`. Reaproveitar a regra que já existe vale mais do que inventar outra.

### O custo do `/overview`, e quando ele deixa de servir

A versão direta é 1 `Query` no registro + **uma `Query` de mês por developer**. Para a squad do case, com
dezenas de pessoas, isso é aceitável e tem a vantagem de não guardar nada derivado — o número sempre vem dos
eventos. Para milhares de pessoas é inviável, e a resposta é o agregado mensal por squad:

```
PK = ORG#<month>        SK = DEV#<developer_id>
atributos: total_cost_micro_usd, total_events, por ferramenta
escrita: ADD na mesma transação do evento
```

Aí o `/overview` inteiro vira **uma** `Query`, já agregada, com custo constante. O preço é o de sempre em
DynamoDB: contadores precisam ser mantidos em sincronia, e qualquer correção ou exclusão de evento tem de
desfazer o contador. Eu começaria sem o agregado e só o introduziria quando o número de developers passasse da
casa das centenas — e deixaria isso escrito, para a decisão não parecer esquecimento.

---

## 4. Onde cada coisa entra nas camadas

A estrutura não muda: quem consome continua declarando o contrato.

- **`internal/domain`** — `SquadSummary` (total da squad, lista de `DeveloperSummary`). A regra de ordenação
  (custo decrescente) vive aqui, não no handler nem na tela, porque é regra e precisa de teste.
- **`internal/service`** — amplia a interface do repositório com `ListDevelopers(ctx, limit, cursor)`. O service
  orquestra: lista, pede o resumo de cada um, monta o total. É aqui que mora a decisão de ordenar e de incluir
  quem não teve uso no mês.
- **`internal/repository`** — a implementação em memória e a do DynamoDB ganham o mesmo método, e **o mesmo teste
  de contrato roda contra as duas**, igual ao que já existe hoje. Esse teste é o que impede a versão em memória
  de mentir sobre a do banco.
- **`internal/handler`** — duas rotas novas, mesmo envelope de erro, mesmos status.

---

## 5. Papéis: admin e pessoa desenvolvedora

Não há autenticação no projeto, e eu **não** simularia uma. Fingir login é pior do que não ter: dá a impressão
de proteção onde não existe nenhuma.

O que eu faria:

- **Hoje, na demonstração:** um seletor de perfil na tela, dito explicitamente como substituto do login, tanto na
  interface quanto aqui. Admin vê o painel da squad; developer vê só a própria tela, que é a que já existe.
- **Em produção:** o `developer_id` vem do token no gateway, não do corpo nem da URL. Um middleware fino no
  handler compara o developer pedido com o do token e responde `403` quando são diferentes, exceto para quem tem
  o papel de admin. É o mesmo lugar onde hoje mora o `X-Request-ID`, então a camada já existe.
- O `POST /events` passaria a ignorar o `developer_id` do corpo e usar o do token, senão qualquer um poderia
  lançar consumo no nome de outra pessoa. Isso muda o contrato do case, e por isso ficaria para depois da entrega.

---

## 6. A tela

Uma rota nova no Angular, reaproveitando o que já existe:

- `SummaryCards` serve igual para a squad: é o mesmo formato de resumo, com outro título.
- A tabela de developers é a tabela por ferramenta com outras colunas — participação no custo, mix de
  ferramentas, previsão, última atividade.
- `projectMonthEnd` já está pronto e vale tanto para uma pessoa quanto para o total da squad.
- Os estados de carregando, erro e vazio seguem a união discriminada que a tela de hoje usa; nada novo.

O que a pessoa desenvolvedora vê continua sendo a tela atual: o consumo dela, o custo e a previsão de fechamento.
Sem teto e sem alerta — o pedido foi acompanhar, não restringir.

---

## 7. Exportação dos dados

Pedido para o painel do admin. Entre XML, planilha e CSV, **CSV é a escolha óbvia** aqui, e vale explicar por quê:

| Formato | Esforço | Problema |
|---|---|---|
| **CSV** | `encoding/csv` da biblioteca padrão, algumas linhas, streaming | Nenhum relevante; o Excel abre direto |
| XLSX | Precisa de biblioteca de terceiro, monta um zip de XML em memória | Dependência nova só para isso, e mais código para defender |
| XML | `encoding/xml` da padrão, mas ninguém consome XML para planilha | O Excel importa mal; resolve menos que o CSV |

### Como eu faria

Um parâmetro na rota que já existe, em vez de rota nova:

```
GET /overview?month=2026-12&format=csv
GET /developers/{id}/events?format=csv
```

- `Content-Type: text/csv; charset=utf-8` e `Content-Disposition: attachment; filename="consumo-2026-12.csv"`.
- Escrita direto no `http.ResponseWriter` com `csv.NewWriter`, sem montar tudo em memória: a listagem já é
  paginada por `LastEvaluatedKey`, então dá para ir escrevendo linha a linha enquanto as páginas chegam.
- O handler escolhe o formato; o service e o repositório não mudam. Isso mantém a regra de que formatação é
  problema da borda.

**Dois detalhes que só aparecem na prática, e que eu já deixaria resolvidos:** o Excel em português espera
**ponto e vírgula** como separador, não vírgula, senão joga a linha inteira numa célula só; e sem **BOM UTF-8**
no começo do arquivo ele estraga os acentos. São duas linhas de código e evitam o "mas abriu tudo torto".

### Por que isso importa além do botão

Com a exportação, o consumo deixa de ser um número que só existe na tela e vira **fonte para uma base**. Um CSV
por mês depositado num bucket já é o suficiente para um catálogo ler o schema e uma consulta SQL rodar por cima,
sem nada ser reprocessado à mão. É também o motivo prático de preferir CSV a planilha: qualquer ferramenta de
pipeline lê CSV nativamente, enquanto `.xlsx` quase sempre exige uma etapa de conversão antes.

O passo seguinte natural, se isso virar rotina, não é exportar maior: é publicar o evento num fluxo contínuo
(DynamoDB Streams) e deixar a base se alimentar sozinha. A exportação resolve o caso de hoje; o stream resolve o
de quando alguém pedir o dado atualizado sem precisar clicar.

### A alternativa mais barata ainda

Gerar o CSV **no próprio frontend**, a partir do que já está carregado, com um `Blob` e um link de download.
Custo quase zero e nenhuma mudança na API. O limite é claro: exporta só o que está na tela, não o mês inteiro.
Eu começaria por aqui para a demonstração e deixaria a rota com `format=csv` como o caminho de verdade, porque é
ela que serve para quem quer o dado completo ou automatizado.

---

## 8. O que fica de fora, de propósito

| Item | Por quê |
|---|---|
| Autenticação de verdade | Precisa de provedor de identidade; não dá para resolver dentro do case sem fingir |
| Teto ou bloqueio por consumo | Decidido explicitamente: a tela informa e projeta, não restringe |
| Agregados pré-calculados | Só valem a partir de centenas de developers; antes disso é complexidade sem retorno |
| Histórico de vários meses na mesma tela | A consulta existiria, mas a leitura visual muda bastante e não é o pedido |

---

## 9. Em que ordem eu faria

1. `Update` idempotente do registro `DEVS` na transação do evento, com teste de contrato nas duas implementações.
2. `GET /developers`, reaproveitando a paginação que já existe.
3. `GET /overview`, na versão sem agregado, com o cálculo e a ordenação testados no domínio.
4. A tela, reaproveitando `SummaryCards` e `projectMonthEnd`.
5. O middleware de papel, já pronto para receber o token quando ele existir.
6. Exportação: o botão de CSV no frontend primeiro, depois o `format=csv` na rota.
7. Só então, e só se o volume pedir, o agregado `ORG#<month>`.

Os passos 1 a 3 são os que eu levaria para uma conversa técnica: é onde está a decisão de modelagem, e é a parte
que eu consigo defender linha a linha.
