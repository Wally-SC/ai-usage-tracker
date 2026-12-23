# AI Usage Tracker — case técnico

Stack: Go 1.22 (net/http), Angular 17 standalone, DynamoDB via LocalStack, Docker Compose.
Tudo sobe com `docker compose up`, sem passo manual.

## Regras de trabalho
- Antes de escrever código com aws-sdk-go-v2 ou Angular, consulte o Context7.
  Não gere essas APIs de memória — as duas mudaram muito.
- Explique a decisão antes de implementar: vou ser arguido sobre este código.
- Prefira menos código bem escrito a mais código esperto.
- Nada entra sem `go test ./...` e `go vet ./...` passando.
- Config sempre por variável de ambiente (endpoint do DynamoDB, nome da tabela, porta).
- Validação acumula TODOS os erros; nunca retorne no primeiro.
- Ao terminar qualquer bloco, atualize a seção correspondente do README.
