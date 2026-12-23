.PHONY: up down reset logs seed test test-api test-front

up:          ## sobe tudo (LocalStack, API, seed, frontend)
	docker compose up --build

down:        ## derruba os containers
	docker compose down

reset:       ## derruba e apaga os dados, para subir do zero
	docker compose down -v

logs:        ## acompanha os logs da API
	docker compose logs -f api

seed:        ## roda o seed de novo contra a API local
	./scripts/seed.sh

test: test-api test-front

test-api:
	cd api && gofmt -l . && go vet ./... && go test ./...

test-front:
	cd frontend && npx ng test
