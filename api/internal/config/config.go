// Package config lê a configuração do ambiente (12-factor) e a valida no
// startup: com configuração inválida a API nem sobe, e a mensagem lista
// todos os problemas de uma vez.
package config

import (
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
)

const (
	BackendDynamoDB = "dynamodb"
	BackendMemory   = "memory"
)

type Config struct {
	Port              string
	DynamoDBEndpoint  string // vazio = endpoint real da AWS
	DynamoDBTable     string
	AWSRegion         string
	StorageBackend    string
	LogLevel          slog.Level
	CORSAllowedOrigin string
}

// Load recebe getenv (os.Getenv em produção) para os testes passarem um
// ambiente controlado.
func Load(getenv func(string) string) (Config, error) {
	get := func(key, fallback string) string {
		if v := strings.TrimSpace(getenv(key)); v != "" {
			return v
		}
		return fallback
	}

	cfg := Config{
		Port:              get("PORT", "8080"),
		DynamoDBEndpoint:  get("DYNAMODB_ENDPOINT", ""),
		DynamoDBTable:     get("DYNAMODB_TABLE", "ai-usage-events"),
		AWSRegion:         get("AWS_REGION", "us-east-1"),
		StorageBackend:    get("STORAGE_BACKEND", BackendDynamoDB),
		CORSAllowedOrigin: get("CORS_ALLOWED_ORIGIN", "http://localhost:4200"),
	}

	var errs []error
	if port, err := strconv.Atoi(cfg.Port); err != nil || port < 1 || port > 65535 {
		errs = append(errs, fmt.Errorf("PORT %q: deve ser um número entre 1 e 65535", cfg.Port))
	}
	if cfg.StorageBackend != BackendDynamoDB && cfg.StorageBackend != BackendMemory {
		errs = append(errs, fmt.Errorf("STORAGE_BACKEND %q: deve ser %q ou %q", cfg.StorageBackend, BackendDynamoDB, BackendMemory))
	}
	if err := cfg.LogLevel.UnmarshalText([]byte(get("LOG_LEVEL", "info"))); err != nil {
		errs = append(errs, fmt.Errorf("LOG_LEVEL %q: deve ser debug, info, warn ou error", getenv("LOG_LEVEL")))
	}
	// "*" liberaria qualquer site a chamar a API pelo navegador do usuário.
	if cfg.CORSAllowedOrigin == "*" ||
		!(strings.HasPrefix(cfg.CORSAllowedOrigin, "http://") || strings.HasPrefix(cfg.CORSAllowedOrigin, "https://")) {
		errs = append(errs, fmt.Errorf("CORS_ALLOWED_ORIGIN %q: deve ser uma origem explícita (ex.: http://localhost:4200), nunca *", cfg.CORSAllowedOrigin))
	}

	if err := errors.Join(errs...); err != nil {
		return Config{}, fmt.Errorf("configuração inválida: %w", err)
	}
	return cfg, nil
}
