# builder: compila um binário estático (sem CGO). Imagem Debian (e não alpine)
# porque o target "test" precisa de gcc para o go test -race.
FROM golang:1.25-bookworm AS builder
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/api ./cmd/api

# test: docker compose --profile test run --rm tests
FROM builder AS test
ENV CGO_ENABLED=1
CMD ["go", "test", "-race", "-count=1", "./..."]

# runtime: distroless sem shell, usuário não-root fixo (uid 10001).
FROM gcr.io/distroless/static-debian12 AS runtime
COPY --from=builder /out/api /api
USER 10001:10001
EXPOSE 8080
# Sem shell/curl na imagem: o próprio binário faz o GET em /health.
HEALTHCHECK --interval=5s --timeout=3s --start-period=5s --retries=10 CMD ["/api", "-healthcheck"]
ENTRYPOINT ["/api"]
