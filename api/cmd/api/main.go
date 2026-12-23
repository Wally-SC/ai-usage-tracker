// Composition root: lê a configuração, monta as dependências e cuida do ciclo
// de vida do servidor HTTP.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"

	"aiusage/internal/config"
	"aiusage/internal/handler"
	"aiusage/internal/repository"
	"aiusage/internal/service"
)

const (
	shutdownTimeout    = 10 * time.Second
	healthcheckTimeout = 2 * time.Second
)

func main() {
	healthcheck := flag.Bool("healthcheck", false, "consulta GET /health desta API e sai com 0 (saudável) ou 1")
	flag.Parse()

	cfg, err := config.Load(os.Getenv)
	if err != nil {
		slog.New(slog.NewJSONHandler(os.Stderr, nil)).Error("api não iniciada", "error", err)
		os.Exit(1)
	}

	// A imagem final é distroless, sem shell nem curl: o HEALTHCHECK do Docker
	// chama o próprio binário com -healthcheck.
	if *healthcheck {
		os.Exit(runHealthcheck(cfg.Port))
	}

	log := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: cfg.LogLevel}))
	if err := run(cfg, log); err != nil {
		log.Error("api encerrada com erro", "error", err)
		os.Exit(1)
	}
}

func run(cfg config.Config, log *slog.Logger) error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	repo, err := newRepository(ctx, cfg)
	if err != nil {
		return err
	}

	svc := service.New(repo, time.Now)
	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler.New(svc, log, cfg.CORSAllowedOrigin),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	serveErr := make(chan error, 1)
	go func() {
		log.Info("api ouvindo",
			"addr", srv.Addr,
			"storage_backend", cfg.StorageBackend,
			"table", cfg.DynamoDBTable,
			"dynamodb_endpoint", cfg.DynamoDBEndpoint,
			"cors_allowed_origin", cfg.CORSAllowedOrigin,
		)
		serveErr <- srv.ListenAndServe()
	}()

	select {
	case err := <-serveErr:
		return fmt.Errorf("servidor http: %w", err)
	case <-ctx.Done():
	}

	// Graceful shutdown: para de aceitar conexões e espera as requisições em
	// andamento terminarem, até o timeout.
	log.Info("sinal recebido, desligando")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("desligar servidor: %w", err)
	}
	log.Info("api desligada")
	return nil
}

// newRepository escolhe a persistência. "memory" serve para rodar a API sem
// LocalStack (demo, desenvolvimento): os dados somem ao reiniciar.
func newRepository(ctx context.Context, cfg config.Config) (service.EventRepository, error) {
	if cfg.StorageBackend == config.BackendMemory {
		return repository.NewMemory(), nil
	}

	awsCfg, err := awsconfig.LoadDefaultConfig(ctx, awsconfig.WithRegion(cfg.AWSRegion))
	if err != nil {
		return nil, fmt.Errorf("carregar config AWS: %w", err)
	}
	client := dynamodb.NewFromConfig(awsCfg, func(o *dynamodb.Options) {
		if cfg.DynamoDBEndpoint != "" {
			o.BaseEndpoint = aws.String(cfg.DynamoDBEndpoint)
		}
	})
	return repository.NewDynamo(client, cfg.DynamoDBTable), nil
}

func runHealthcheck(port string) int {
	client := http.Client{Timeout: healthcheckTimeout}
	resp, err := client.Get("http://127.0.0.1:" + port + "/health")
	if err != nil {
		return 1
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return 1
	}
	return 0
}
