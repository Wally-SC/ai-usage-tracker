package repository

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"

	"aiusage/internal/domain"
)

// fakeWriter responde a sequência de erros que o teste pedir, um por tentativa,
// e conta quantas vezes foi chamado.
type fakeWriter struct {
	errs  []error
	calls int
}

func (f *fakeWriter) TransactWriteItems(context.Context, *dynamodb.TransactWriteItemsInput, ...func(*dynamodb.Options)) (*dynamodb.TransactWriteItemsOutput, error) {
	f.calls++
	if f.calls <= len(f.errs) {
		return nil, f.errs[f.calls-1]
	}
	return &dynamodb.TransactWriteItemsOutput{}, nil
}

func canceledWith(codes ...string) error {
	reasons := make([]types.CancellationReason, len(codes))
	for i, c := range codes {
		reasons[i] = types.CancellationReason{Code: aws.String(c)}
	}
	return &types.TransactionCanceledException{
		Message:             aws.String("Transaction cancelled"),
		CancellationReasons: reasons,
	}
}

// Sem a nova tentativa, um TransactionConflict chegava ao handler como erro
// desconhecido e virava 500, mesmo sendo uma escrita perfeitamente válida.
func TestTransactWithRetry(t *testing.T) {
	outro := errors.New("falha de rede")

	tests := []struct {
		name      string
		errs      []error
		wantCalls int
		wantErr   error
		wantOK    bool
	}{
		{
			name:      "passa de primeira",
			wantCalls: 1,
			wantOK:    true,
		},
		{
			name:      "conflito resolve na segunda tentativa",
			errs:      []error{canceledWith("TransactionConflict", "None")},
			wantCalls: 2,
			wantOK:    true,
		},
		{
			name:      "conflito resolve na última tentativa",
			errs:      []error{canceledWith("TransactionConflict"), canceledWith("TransactionConflict")},
			wantCalls: transactMaxAttempts,
			wantOK:    true,
		},
		{
			name: "conflito insistente para no teto de tentativas",
			errs: []error{
				canceledWith("TransactionConflict"),
				canceledWith("TransactionConflict"),
				canceledWith("TransactionConflict"),
			},
			wantCalls: transactMaxAttempts,
		},
		{
			name:      "condição falhou é duplicata, e não repete",
			errs:      []error{canceledWith("None", "ConditionalCheckFailed")},
			wantCalls: 1,
			wantErr:   domain.ErrDuplicate,
		},
		{
			name:      "duplicata junto de conflito continua duplicata",
			errs:      []error{canceledWith("TransactionConflict", "ConditionalCheckFailed")},
			wantCalls: 1,
			wantErr:   domain.ErrDuplicate,
		},
		{
			name:      "erro que não é cancelamento não repete",
			errs:      []error{outro},
			wantCalls: 1,
			wantErr:   outro,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			w := &fakeWriter{errs: tt.errs}

			err := transactWithRetry(context.Background(), w, &dynamodb.TransactWriteItemsInput{})

			if w.calls != tt.wantCalls {
				t.Errorf("tentativas = %d, queria %d", w.calls, tt.wantCalls)
			}
			switch {
			case tt.wantOK:
				if err != nil {
					t.Errorf("queria sucesso, veio %v", err)
				}
			case tt.wantErr != nil:
				if !errors.Is(err, tt.wantErr) {
					t.Errorf("erro = %v, queria %v", err, tt.wantErr)
				}
			default:
				var canceled *types.TransactionCanceledException
				if !errors.As(err, &canceled) {
					t.Errorf("queria o cancelamento de volta, veio %v", err)
				}
				if errors.Is(err, domain.ErrDuplicate) {
					t.Error("conflito não pode virar duplicata: seriam 409 em vez de erro real")
				}
			}
		})
	}
}

// O cancelamento do contexto interrompe a espera entre tentativas, em vez de
// segurar a requisição até o fim do backoff.
func TestTransactWithRetryRespeitaContexto(t *testing.T) {
	w := &fakeWriter{errs: []error{canceledWith("TransactionConflict"), canceledWith("TransactionConflict")}}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	start := time.Now()
	err := transactWithRetry(ctx, w, &dynamodb.TransactWriteItemsInput{})

	if !errors.Is(err, context.Canceled) {
		t.Errorf("erro = %v, queria context.Canceled", err)
	}
	if w.calls != 1 {
		t.Errorf("tentativas = %d, queria 1", w.calls)
	}
	if d := time.Since(start); d >= transactRetryDelay {
		t.Errorf("esperou %v: devia desistir sem cumprir o backoff", d)
	}
}
