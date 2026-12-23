---
name: ddb-localstack
description: Acesso ao DynamoDB via LocalStack. Usar ao mexer no repository ou no init do LocalStack.
---

- Use Query sempre que possível; nunca use Scan nas 3 consultas do case (gravar, listar por developer, resumo do mês).
- Modele as chaves para que "eventos de um developer ordenados por tempo" e "eventos de um developer num mês" sejam Query por partition key + condição na sort key.
- Use `ScanIndexForward=false` para obter do mais recente para o mais antigo.
- Pagine com `LastEvaluatedKey` / `ExclusiveStartKey`; exponha ao cliente como `next_token` opaco (ex.: base64 da chave).
- Garanta idempotência com `ConditionExpression: attribute_not_exists(...)` no PutItem; trate `ConditionalCheckFailedException` como duplicado (409).
- No resumo, continue paginando a Query até `LastEvaluatedKey` vazio antes de somar.
- Leia endpoint, região e nome da tabela de variáveis de ambiente; configure o endpoint customizado no client só quando a variável existir.
- Crie a tabela automaticamente no startup via script em `infra/localstack/` montado em `/etc/localstack/init/ready.d/`; torne o script idempotente.
- Faça o `/health` checar o DynamoDB de verdade (ex.: DescribeTable), não só retornar 200.
- Documente no README as chaves escolhidas e por que atendem cada consulta.
