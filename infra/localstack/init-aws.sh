#!/bin/bash
# Roda dentro do LocalStack quando ele fica pronto (ready.d). Idempotente:
# se a tabela já existe, não faz nada.
set -euo pipefail

TABLE="${DYNAMODB_TABLE:-ai-usage-events}"

if awslocal dynamodb describe-table --table-name "$TABLE" >/dev/null 2>&1; then
  echo "tabela $TABLE já existe"
  exit 0
fi

# Single-table: PK/SK genéricas guardam eventos (DEV#… / TS#…) e as travas de
# idempotência (EVT#… / META).
awslocal dynamodb create-table \
  --table-name "$TABLE" \
  --attribute-definitions AttributeName=PK,AttributeType=S AttributeName=SK,AttributeType=S \
  --key-schema AttributeName=PK,KeyType=HASH AttributeName=SK,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST

awslocal dynamodb wait table-exists --table-name "$TABLE"
echo "tabela $TABLE criada"
