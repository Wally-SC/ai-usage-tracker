# Uso de IA no desenvolvimento

> **Ferramenta:** Claude (**Claude Code**, no terminal), usado como par técnico. O registro abaixo é factual. As
> seções marcadas com ✍️ devem ser revisadas e completadas pelo autor com a própria perspectiva antes da entrega.

## 1. Como a IA foi configurada

Antes de escrever código, o repositório foi preparado para **restringir e orientar** a IA, em vez de deixá-la
gerar livremente:

| Artefato | Para quê |
|---|---|
| `CLAUDE.md` | Regras do projeto: consultar a documentação atual antes de usar aws-sdk-go-v2 e Angular; **explicar cada decisão antes de implementar**; preferir menos código bem escrito; nada entra sem `go test` e `go vet` passando; configuração por variável de ambiente; validação que acumula todos os erros |
| `.claude/skills/go-api-layers` | Padrões da API Go: handler fino, interface do repositório declarada no service, erros sentinela, testes table-driven sem framework de mock |
| `.claude/skills/ddb-localstack` | Padrões do DynamoDB: só `Query` (nunca `Scan`), `ScanIndexForward=false`, `next_token` opaco, idempotência com `attribute_not_exists`, `/health` que consulta o banco de verdade |
| `.claude/skills/angular-estados` | Padrões do frontend: standalone, signals, estado como tipo explícito, service tipado, 404 ≠ erro |
| `.claude/agents/revisor.md` | Agente que revisa o repositório contra os critérios do case e lista só problemas reais |
| `.claude/hooks/gofmt.sh` | Formata cada `.go` editado pela IA |
| MCPs | **Context7** (documentação atual do aws-sdk-go-v2), **angular-cli** (guia de boas práticas e documentação da versão 22) e **dynamodb** |

## 2. Prompts principais

### Prompt 1 — Preparação do ambiente

> Você vai preparar este diretório para eu desenvolver um case técnico. Execute tudo você mesmo via Bash e só me
> pergunte algo se um passo falhar. Não faça git commit. […] Avaliado com peso alto: organização do código Go,
> separação de responsabilidades, tratamento de erros, modelagem do DynamoDB documentada, componentes/service/
> tipagem no Angular com estados de loading/erro/vazio, testes que verificam comportamento real, README.

Resultado: as skills, o agente revisor, o hook e os MCPs da seção 1.

### Prompt 2 — Implementação

> pode começar use as skills necessarias

A IA apresentou a modelagem do DynamoDB e a organização em camadas **antes** de escrever código, como pede o
`CLAUDE.md`, e implementou um bloco por vez: API e modelagem → seed e frontend → CI e Makefile.

### Prompt 3 — Revisão independente

> rode a revisor

O agente `revisor` leu o código contra os critérios do case e listou 9 problemas (seção 5).

### Prompt 4 — Correções

> corrija [os achados] e envie

✍️ *Adicione aqui os demais prompts relevantes (ajustes, perguntas de revisão, pedidos de explicação), incluindo os
usados no formulário de registro de evento e na paginação da tela.*

## 3. Onde a IA mais ajudou

- **Documentação atual em vez de memória:** antes do código do DynamoDB, a IA consultou via Context7 o
  `BaseEndpoint`, o `TransactionCanceledException.CancellationReasons` e o `NewQueryPaginator` do aws-sdk-go-v2.
  No Angular, consultou o guia da versão 22, que trouxe `@Service()` e o `HttpClient` já disponível sem
  `provideHttpClient`.
- **Modelagem com justificativa:** o formato de largura fixa do `sk` e a trava `EVENT#<id>` para o 409 vieram
  com o motivo. Sem a trava, o mesmo `event_id` com outro timestamp passaria pela condição.
- **Verificação real, não só testes:** cada bloco foi conferido com `docker compose up` do zero e `curl` contra
  o LocalStack, incluindo provar que um duplicado rejeitado não deixa nenhum item gravado.
- **Provar que o teste pega o bug:** o teste de contrato foi rodado contra a versão antiga do código, falhou no
  caso esperado e só então a correção foi aceita.

✍️ *Complete com sua visão: onde você sentiu mais ganho? O que foi novo para você (Go, DynamoDB, Angular)?*

## 4. Sugestões modificadas ou descartadas

| Sugestão | O que foi feito | Por quê |
|---|---|---|
| Hook com `$CLAUDE_FILE_PATHS` (do prompt de preparação) | Substituído por um script que lê o caminho do arquivo do JSON recebido no stdin | A variável não existe no Claude Code. O hook rodaria sem arquivo e falharia em silêncio |
| GSI por timestamp | Descartado | A sort key composta `timestamp#event_id` já ordena, sem o custo de escrita e a consistência eventual de um índice |
| Partição por mês (`DEV#alice#2026-12`) | Descartado | Deixaria "eventos mais recentes" espalhado por várias partições |
| Reduzir `limit > 100` para 100 sem avisar | Descartado: responde 400 | Erro explícito é mais fácil de depurar |
| Go 1.22 no `go.mod` | Ficou 1.25 | É o mínimo exigido pelo aws-sdk-go-v2 atual. Ainda cumpre o "1.22+" do case |
| OnPush implícito (guia do Angular 22) | Declarado explicitamente | Regra do projeto (skill `angular-estados`) |

✍️ *Registre aqui qualquer sugestão que você mesmo rejeitou ou alterou durante a revisão.*

## 5. Erros e limitações identificados nas respostas da IA

| Problema na primeira versão da IA | Como foi detectado | Correção |
|---|---|---|
| Com **dois** campos numéricos de tipo errado, o segundo sumia do 400: o `encoding/json` deixava o campo valendo 0, que passava em `cost_usd >= 0` | Agente `revisor` | Decodificação campo a campo (`handler/decode.go`), com teste dos dois campos |
| Com `limit` igual ao número de itens restantes, o DynamoDB devolvia um `next_token` que levava a uma página vazia, e o repositório em memória não fazia isso. O README afirmava "mesma semântica" sem prova | Agente `revisor` | `Limit = limit + 1` e teste de contrato contra as duas implementações. O teste falha com o código antigo |
| `developer_id` aparado na gravação, mas não na consulta: `" alice"` gravava `alice` e `GET /developers/%20alice` dava 404 | Agente `revisor` | Mesmo `TrimSpace` nas consultas |
| Conteúdo depois do JSON (`{…} lixo`) era aceito com 201; rota e método errados respondiam texto puro | Agente `revisor` | 400 para conteúdo extra; 404/405 no formato `{"errors":[…]}` |
| O seed deixava o mês corrente vazio se rodasse no dia 1 | Agente `revisor` | Eventos limitados ao início do mês, verificados simulando "dia 1, 00:30" |
| Script de init versionado sem permissão de execução (commit no Windows). Funcionava localmente porque o Docker Desktop monta arquivos como 0777 | Job `smoke` do CI (`Permission denied` no log do LocalStack) | `git update-index --chmod=+x` |
| No CI, a IA supôs que `docker compose wait` imprimia só o código de saída | CI falhou com o seed tendo funcionado | Leitura do código via `docker inspect` |
| Edição com `perl` gerou um `\n` literal no `seed.sh` | Revisão do arquivo antes de rodar | Corrigido manualmente |
| Template Angular misturando `@switch` e `@if` para os estados | Revisão do próprio código | Uma única cadeia `@if` sobre `@let`, que também estreita o tipo |
| O hook de `gofmt` não formatou uma edição (o Go não estava no PATH da sessão) | `gofmt -l` antes do commit e no CI | Formatação manual; o CI falha se algo escapar |
| A IA escreveu no README uma frase na voz do autor ("revisada por mim") | Revisão do texto | Reescrita em termos neutros |

✍️ *Acrescente erros que você encontrou ao revisar o código.*

## 6. O que eu verifiquei pessoalmente

✍️ *Descreva o que você leu, executou ou mudou por conta própria, e o que consegue explicar na entrevista
(modelagem, cálculo do resumo, validação, estados do frontend).*
