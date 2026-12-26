.PHONY: help demo check up down reset logs seed test test-local test-api test-front test-integration lint

help:            ## mostra os comandos disponíveis
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2}'

demo:            ## prepara a demonstração do zero: apaga os dados, sobe tudo, popula e confere
	docker compose down -v
	docker compose up -d --build
	@docker compose wait seed >/dev/null 2>&1 || true
	@code=$$(docker inspect -f '{{.State.ExitCode}}' "$$(docker compose ps -aq seed)"); \
	 if [ "$$code" != "0" ]; then echo "seed terminou com código $$code"; docker compose logs seed; exit 1; fi
	@echo "ok  seed concluído"
	@$(MAKE) --no-print-directory check

check:           ## confere que API, dados e frontend respondem
	@curl -fsS http://localhost:8080/health > /dev/null && echo "ok  /health"
	@curl -fsS "http://localhost:8080/developers/dev-123/summary" > /dev/null && echo "ok  resumo do dev-123"
	@curl -fsS "http://localhost:8080/developers/dev-123/events?limit=5" > /dev/null && echo "ok  eventos do dev-123"
	@curl -fsS "http://localhost:8080/overview?limit=10" > /dev/null && echo "ok  painel da squad"
	@curl -fsS -o /dev/null http://localhost:4200/ && echo "ok  frontend em :4200"
	@echo "pronto para demonstrar: http://localhost:4200"

up:              ## sobe tudo (LocalStack, API, seed, frontend)
	docker compose up --build

down:            ## derruba os containers
	docker compose down

reset:           ## derruba e apaga os dados, para subir do zero
	docker compose down -v

logs:            ## acompanha os logs da API
	docker compose logs -f api

seed:            ## roda o seed de novo contra a API local
	./scripts/seed.sh

test:            ## testes Go com -race no Docker (profile test), inclusive contra o LocalStack
	docker compose --profile test run --rm tests

test-local: test-api test-front ## testes com as ferramentas locais (Go e Node), sem Docker

test-api:        ## verifica formatação, vet e testes Go com -race
	cd api && test -z "$$(gofmt -l .)" && go vet ./... && go test -race ./...

test-front:      ## roda os testes unitários do Angular (Vitest)
	cd frontend && npx ng test --watch=false

test-integration: ## roda o contrato do DynamoDB contra o LocalStack (:4566)
	cd api && DYNAMODB_ENDPOINT=http://localhost:4566 go test -count=1 -race -run TestDynamoContract -v ./internal/repository/

lint:            ## valida formatação, vet Go e build do frontend
	cd api && test -z "$$(gofmt -l .)" && go vet ./...
	cd frontend && npx ng build --configuration production
