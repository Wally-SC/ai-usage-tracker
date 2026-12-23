package config

import (
	"log/slog"
	"strings"
	"testing"
)

func env(values map[string]string) func(string) string {
	return func(key string) string { return values[key] }
}

func TestLoadPadroes(t *testing.T) {
	cfg, err := Load(env(nil))

	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	want := Config{
		Port:              "8080",
		DynamoDBTable:     "ai-usage-events",
		AWSRegion:         "us-east-1",
		StorageBackend:    BackendDynamoDB,
		LogLevel:          slog.LevelInfo,
		CORSAllowedOrigin: "http://localhost:4200",
	}
	if cfg != want {
		t.Errorf("config = %+v, quer %+v", cfg, want)
	}
}

func TestLoadLeAmbiente(t *testing.T) {
	cfg, err := Load(env(map[string]string{
		"PORT":                "9090",
		"DYNAMODB_ENDPOINT":   "http://localstack:4566",
		"DYNAMODB_TABLE":      "outra-tabela",
		"STORAGE_BACKEND":     "memory",
		"LOG_LEVEL":           "DEBUG",
		"CORS_ALLOWED_ORIGIN": "https://painel.exemplo.com",
	}))

	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if cfg.Port != "9090" || cfg.DynamoDBTable != "outra-tabela" || cfg.StorageBackend != BackendMemory ||
		cfg.LogLevel != slog.LevelDebug || cfg.CORSAllowedOrigin != "https://painel.exemplo.com" {
		t.Errorf("config = %+v", cfg)
	}
}

func TestLoadAcumulaTodosOsErros(t *testing.T) {
	_, err := Load(env(map[string]string{
		"PORT":                "abc",
		"STORAGE_BACKEND":     "postgres",
		"LOG_LEVEL":           "verbose",
		"CORS_ALLOWED_ORIGIN": "*",
	}))

	if err == nil {
		t.Fatal("esperava erro de configuração")
	}
	for _, variable := range []string{"PORT", "STORAGE_BACKEND", "LOG_LEVEL", "CORS_ALLOWED_ORIGIN"} {
		if !strings.Contains(err.Error(), variable) {
			t.Errorf("erro não menciona %s: %v", variable, err)
		}
	}
}
