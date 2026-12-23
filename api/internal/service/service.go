package service

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

const (
	DefaultLimit = 20
	MaxLimit     = 100
	monthLayout  = "2006-01"
)

// Repository é o que o service precisa da persistência. Fica declarada aqui,
// no consumidor, para o service não depender do DynamoDB.
type Repository interface {
	// Save grava o evento e devolve ErrDuplicate se o event_id já existe.
	Save(ctx context.Context, e Event) error
	// ListByDeveloper devolve até limit eventos, do mais recente para o mais
	// antigo, começando depois de cursor (vazio = do início). O cursor
	// devolvido é vazio quando não há mais páginas.
	ListByDeveloper(ctx context.Context, developerID string, limit int, cursor string) ([]Event, string, error)
	// ListByDeveloperInMonth devolve todos os eventos do mês ("AAAA-MM", em UTC).
	ListByDeveloperInMonth(ctx context.Context, developerID, month string) ([]Event, error)
	Ping(ctx context.Context) error
}

// As consultas aparam o developer_id do mesmo jeito que a gravação (ValidateEvent),
// para " alice" na URL achar o que foi gravado como "alice".
var errDeveloperRequired = FieldError{Field: "developer_id", Message: "é obrigatório"}

type EventPage struct {
	Events    []Event `json:"events"`
	NextToken string  `json:"next_token,omitempty"`
}

type Service struct {
	repo Repository
	now  func() time.Time
}

// New recebe o relógio como dependência para os testes controlarem "agora".
func New(repo Repository, now func() time.Time) *Service {
	return &Service{repo: repo, now: now}
}

func (s *Service) CreateEvent(ctx context.Context, in EventInput) (Event, error) {
	e, errs := ValidateEvent(in, s.now())
	if len(errs) > 0 {
		return Event{}, &ValidationError{Errors: errs}
	}
	if err := s.repo.Save(ctx, e); err != nil {
		return Event{}, fmt.Errorf("salvar evento %s: %w", e.EventID, err)
	}
	return e, nil
}

// ListEvents valida limit e next_token juntos, para devolver os dois erros
// se ambos vierem errados. O next_token é o cursor do repositório em base64:
// para o cliente ele é opaco.
func (s *Service) ListEvents(ctx context.Context, developerID, limitParam, nextToken string) (EventPage, error) {
	developerID = strings.TrimSpace(developerID)
	var errs []FieldError
	if developerID == "" {
		errs = append(errs, errDeveloperRequired)
	}

	limit, err := parseLimit(limitParam)
	if err != nil {
		errs = append(errs, FieldError{Field: "limit", Message: err.Error()})
	}

	cursor, decodeErr := base64.RawURLEncoding.DecodeString(nextToken)
	if decodeErr != nil {
		errs = append(errs, FieldError{Field: "next_token", Message: "inválido"})
	}

	if len(errs) > 0 {
		return EventPage{}, &ValidationError{Errors: errs}
	}

	events, next, err := s.repo.ListByDeveloper(ctx, developerID, limit, string(cursor))
	if errors.Is(err, ErrInvalidCursor) {
		return EventPage{}, invalid("next_token", "inválido")
	}
	if err != nil {
		return EventPage{}, fmt.Errorf("listar eventos de %s: %w", developerID, err)
	}

	// Sem token e sem eventos: o developer não tem dados. Com token, uma
	// página vazia é só o fim da lista.
	if len(events) == 0 && nextToken == "" {
		return EventPage{}, ErrNotFound
	}
	if events == nil {
		events = []Event{} // serializa como [] e não null
	}

	page := EventPage{Events: events}
	if next != "" {
		page.NextToken = base64.RawURLEncoding.EncodeToString([]byte(next))
	}
	return page, nil
}

// MonthlySummary usa o mês corrente (UTC) quando month vem vazio. Responde
// ErrNotFound só se o developer não tem nenhum evento: um mês sem uso de um
// developer conhecido é um resumo zerado, não um 404.
func (s *Service) MonthlySummary(ctx context.Context, developerID, month string) (Summary, error) {
	developerID = strings.TrimSpace(developerID)
	var errs []FieldError
	if developerID == "" {
		errs = append(errs, errDeveloperRequired)
	}
	if month == "" {
		month = s.now().UTC().Format(monthLayout)
	}
	if _, err := time.Parse(monthLayout, month); err != nil {
		errs = append(errs, FieldError{Field: "month", Message: "deve estar no formato AAAA-MM, ex.: 2026-12"})
	}
	if len(errs) > 0 {
		return Summary{}, &ValidationError{Errors: errs}
	}

	events, err := s.repo.ListByDeveloperInMonth(ctx, developerID, month)
	if err != nil {
		return Summary{}, fmt.Errorf("buscar eventos de %s em %s: %w", developerID, month, err)
	}

	if len(events) == 0 {
		latest, _, err := s.repo.ListByDeveloper(ctx, developerID, 1, "")
		if err != nil {
			return Summary{}, fmt.Errorf("verificar se %s tem eventos: %w", developerID, err)
		}
		if len(latest) == 0 {
			return Summary{}, ErrNotFound
		}
	}

	return Summarize(developerID, month, events), nil
}

func (s *Service) Health(ctx context.Context) error {
	if err := s.repo.Ping(ctx); err != nil {
		return fmt.Errorf("acessar banco: %w", err)
	}
	return nil
}

func parseLimit(raw string) (int, error) {
	if raw == "" {
		return DefaultLimit, nil
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n < 1 || n > MaxLimit {
		return 0, fmt.Errorf("deve ser um inteiro entre 1 e %d", MaxLimit)
	}
	return n, nil
}
