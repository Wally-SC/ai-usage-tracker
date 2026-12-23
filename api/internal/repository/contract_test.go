package repository

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"

	"aiusage/internal/service"
)

// O mesmo contrato roda contra as duas implementações. É o que sustenta a
// afirmação de que o Memory (usado nos testes de handler e service) se
// comporta como o DynamoDB.

func TestMemoryContract(t *testing.T) {
	runContract(t, func(*testing.T) service.Repository { return NewMemory() })
}

// TestDynamoContract roda contra o LocalStack (ou DynamoDB real) quando
// DYNAMODB_ENDPOINT está definido, ex.:
//
//	DYNAMODB_ENDPOINT=http://localhost:4566 go test ./internal/repository/
//
// Cada subteste cria a própria tabela e a apaga no fim.
func TestDynamoContract(t *testing.T) {
	endpoint := os.Getenv("DYNAMODB_ENDPOINT")
	if endpoint == "" {
		t.Skip("DYNAMODB_ENDPOINT não definido; pulando teste de integração com DynamoDB")
	}
	cfg, err := config.LoadDefaultConfig(context.Background(),
		config.WithRegion("us-east-1"),
		config.WithCredentialsProvider(credentials.NewStaticCredentialsProvider("test", "test", "")),
	)
	if err != nil {
		t.Fatal(err)
	}
	client := dynamodb.NewFromConfig(cfg, func(o *dynamodb.Options) { o.BaseEndpoint = aws.String(endpoint) })

	runContract(t, func(t *testing.T) service.Repository {
		return NewDynamo(client, createTable(t, client))
	})
}

func createTable(t *testing.T, client *dynamodb.Client) string {
	t.Helper()
	ctx := context.Background()
	table := fmt.Sprintf("contract_%d", time.Now().UnixNano())
	_, err := client.CreateTable(ctx, &dynamodb.CreateTableInput{
		TableName: aws.String(table),
		AttributeDefinitions: []types.AttributeDefinition{
			{AttributeName: aws.String("pk"), AttributeType: types.ScalarAttributeTypeS},
			{AttributeName: aws.String("sk"), AttributeType: types.ScalarAttributeTypeS},
		},
		KeySchema: []types.KeySchemaElement{
			{AttributeName: aws.String("pk"), KeyType: types.KeyTypeHash},
			{AttributeName: aws.String("sk"), KeyType: types.KeyTypeRange},
		},
		BillingMode: types.BillingModePayPerRequest,
	})
	if err != nil {
		t.Fatalf("criar tabela: %v", err)
	}
	t.Cleanup(func() {
		_, _ = client.DeleteTable(context.Background(), &dynamodb.DeleteTableInput{TableName: aws.String(table)})
	})
	waiter := dynamodb.NewTableExistsWaiter(client)
	if err := waiter.Wait(ctx, &dynamodb.DescribeTableInput{TableName: aws.String(table)}, 30*time.Second); err != nil {
		t.Fatalf("esperar tabela: %v", err)
	}
	return table
}

var base = time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)

func event(n int, dev string, at time.Time) service.Event {
	return service.Event{
		EventID:     fmt.Sprintf("00000000-0000-4000-8000-%012d", n),
		DeveloperID: dev,
		Tool:        service.ToolCopilot,
		Quantity:    1,
		CostUSD:     0.1,
		Timestamp:   at,
	}
}

func saveAll(t *testing.T, repo service.Repository, events ...service.Event) {
	t.Helper()
	for _, e := range events {
		if err := repo.Save(context.Background(), e); err != nil {
			t.Fatalf("salvar %s: %v", e.EventID, err)
		}
	}
}

func ids(events []service.Event) []string {
	out := make([]string, len(events))
	for i, e := range events {
		out[i] = e.EventID[len(e.EventID)-2:]
	}
	return out
}

func runContract(t *testing.T, newRepo func(*testing.T) service.Repository) {
	ctx := context.Background()

	t.Run("event_id duplicado com outro developer e timestamp não grava nada", func(t *testing.T) {
		repo := newRepo(t)
		saveAll(t, repo, event(1, "alice", base))

		err := repo.Save(ctx, event(1, "bob", base.Add(time.Hour)))

		if !errors.Is(err, service.ErrDuplicate) {
			t.Fatalf("erro = %v, quer ErrDuplicate", err)
		}
		if got, _, _ := repo.ListByDeveloper(ctx, "bob", 10, ""); len(got) != 0 {
			t.Errorf("bob tem %d eventos; a gravação duplicada não deveria persistir nada", len(got))
		}
	})

	t.Run("lista do mais recente para o mais antigo, só do developer", func(t *testing.T) {
		repo := newRepo(t)
		saveAll(t, repo,
			event(1, "alice", base.Add(1*time.Hour)),
			event(2, "alice", base.Add(3*time.Hour)),
			event(3, "alice", base.Add(2*time.Hour)),
			event(4, "bob", base.Add(4*time.Hour)),
		)

		got, next, err := repo.ListByDeveloper(ctx, "alice", 10, "")

		if err != nil {
			t.Fatal(err)
		}
		if fmt.Sprint(ids(got)) != "[02 03 01]" || next != "" {
			t.Errorf("ids = %v, next = %q; quer [02 03 01] sem next", ids(got), next)
		}
	})

	t.Run("sem next_token quando sobram exatamente limit itens", func(t *testing.T) {
		repo := newRepo(t)
		saveAll(t, repo, event(1, "alice", base), event(2, "alice", base.Add(time.Hour)))

		got, next, err := repo.ListByDeveloper(ctx, "alice", 2, "")

		if err != nil {
			t.Fatal(err)
		}
		if len(got) != 2 || next != "" {
			t.Errorf("veio %d itens e next %q; quer 2 itens e nenhum next", len(got), next)
		}
	})

	t.Run("páginas cobrem tudo sem repetir", func(t *testing.T) {
		repo := newRepo(t)
		for i := 1; i <= 5; i++ {
			saveAll(t, repo, event(i, "alice", base.Add(time.Duration(i)*time.Minute)))
		}

		var all []string
		cursor := ""
		for page := 0; page < 10; page++ {
			got, next, err := repo.ListByDeveloper(ctx, "alice", 2, cursor)
			if err != nil {
				t.Fatal(err)
			}
			all = append(all, ids(got)...)
			if next == "" {
				break
			}
			cursor = next
		}

		if fmt.Sprint(all) != "[05 04 03 02 01]" {
			t.Errorf("paginação trouxe %v; quer [05 04 03 02 01]", all)
		}
	})

	t.Run("cursor forjado é rejeitado", func(t *testing.T) {
		repo := newRepo(t)
		_, _, err := repo.ListByDeveloper(ctx, "alice", 2, "lixo")
		if !errors.Is(err, service.ErrInvalidCursor) {
			t.Errorf("erro = %v, quer ErrInvalidCursor", err)
		}
	})

	t.Run("filtro do mês usa UTC e não vaza para meses vizinhos", func(t *testing.T) {
		repo := newRepo(t)
		saveAll(t, repo,
			event(1, "alice", time.Date(2026, 11, 30, 23, 59, 59, 0, time.UTC)),
			event(2, "alice", time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)),
			event(3, "alice", time.Date(2026, 12, 31, 23, 59, 59, 999999999, time.UTC)),
			event(4, "alice", time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)),
		)

		got, err := repo.ListByDeveloperInMonth(ctx, "alice", "2026-12")

		if err != nil {
			t.Fatal(err)
		}
		if len(got) != 2 {
			t.Errorf("dezembro tem %d eventos (%v); quer 2 (02 e 03)", len(got), ids(got))
		}
	})

	t.Run("escritas concorrentes com o mesmo event_id aceitam só uma", func(t *testing.T) {
		repo := newRepo(t)
		const workers = 8
		var created, duplicates atomic.Int32
		var wg sync.WaitGroup
		start := make(chan struct{})

		for i := 0; i < workers; i++ {
			wg.Add(1)
			go func(idx int) {
				defer wg.Done()
				<-start
				err := repo.Save(ctx, event(1, fmt.Sprintf("dev-%d", idx), base.Add(time.Duration(idx)*time.Minute)))
				switch {
				case err == nil:
					created.Add(1)
				case errors.Is(err, service.ErrDuplicate):
					duplicates.Add(1)
				default:
					t.Errorf("worker %d: erro inesperado: %v", idx, err)
				}
			}(i)
		}

		close(start)
		wg.Wait()

		if created.Load() != 1 || duplicates.Load() != workers-1 {
			t.Errorf("created=%d, duplicates=%d; quer 1 e %d", created.Load(), duplicates.Load(), workers-1)
		}
	})
}
