#!/bin/bash
# Roda dentro do LocalStack quando ele fica pronto (ready.d). Idempotente:
# se a tabela já existe, não faz nada.
set -euo pipefail

TABLE="${TABLE_NAME:-ai_usage_events}"

if awslocal dynamodb describe-table --table-name "$TABLE" >/dev/null 2>&1; then
  echo "tabela $TABLE já existe"
  exit 0
fi

awslocal dynamodb create-table \
  --table-name "$TABLE" \
  --attribute-definitions AttributeName=pk,AttributeType=S AttributeName=sk,AttributeType=S \
  --key-schema AttributeName=pk,KeyType=HASH AttributeName=sk,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST

awslocal dynamodb wait table-exists --table-name "$TABLE"
echo "tabela $TABLE criada"
