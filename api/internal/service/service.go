package service

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"aiusage/internal/domain"
)

const (
	DefaultLimit = 20
	MaxLimit     = 100
	monthLayout  = "2006-01"
)

// EventRepository é a porta de persistência de que o service precisa. Fica
// declarada aqui, no consumidor, para o service não depender do DynamoDB.
type EventRepository interface {
	// Save grava o evento e devolve domain.ErrDuplicate se o event_id já existe.
	Save(ctx context.Context, e domain.Event) error
	// ListByDeveloper devolve até limit eventos, do mais recente para o mais
	// antigo, começando depois de cursor (vazio = do início). O cursor
	// devolvido é vazio quando não há mais páginas.
	ListByDeveloper(ctx context.Context, developerID string, limit int, cursor string) ([]domain.Event, string, error)
	// ListByDeveloperInMonth devolve todos os eventos do mês ("AAAA-MM", em UTC).
	ListByDeveloperInMonth(ctx context.Context, developerID, month string) ([]domain.Event, error)
	// ListDevelopers devolve até limit developers conhecidos, em ordem
	// alfabética, começando depois de cursor (vazio = do início).
	ListDevelopers(ctx context.Context, limit int, cursor string) ([]string, string, error)
	Ping(ctx context.Context) error
}

// As consultas aparam o developer_id do mesmo jeito que a gravação
// (domain.ValidateEvent), para " dev-123" na URL achar "dev-123".
var errDeveloperRequired = domain.FieldError{Field: "developer_id", Message: "é obrigatório"}

type EventPage struct {
	Items     []domain.Event `json:"items"`
	NextToken string         `json:"next_token,omitempty"`
}

type Service struct {
	repo  EventRepository
	clock func() time.Time
}

// New recebe o relógio como dependência para os testes controlarem "agora".
func New(repo EventRepository, clock func() time.Time) *Service {
	return &Service{repo: repo, clock: clock}
}

func (s *Service) CreateEvent(ctx context.Context, in domain.EventInput) (domain.Event, error) {
	e, errs := domain.ValidateEvent(in, s.clock())
	if len(errs) > 0 {
		return domain.Event{}, &domain.ValidationError{Errors: errs}
	}
	if err := s.repo.Save(ctx, e); err != nil {
		return domain.Event{}, fmt.Errorf("salvar evento %s: %w", e.EventID, err)
	}
	return e, nil
}

// ListEvents valida developer, limit e next_token juntos, para devolver todos
// os erros de uma vez. O next_token é o cursor do repositório em base64:
// para o cliente ele é opaco.
func (s *Service) ListEvents(ctx context.Context, developerID, limitParam, nextToken string) (EventPage, error) {
	developerID = strings.TrimSpace(developerID)
	var errs []domain.FieldError
	if developerID == "" {
		errs = append(errs, errDeveloperRequired)
	}

	limit, err := parseLimit(limitParam)
	if err != nil {
		errs = append(errs, domain.FieldError{Field: "limit", Message: err.Error()})
	}

	cursor, decodeErr := base64.RawURLEncoding.DecodeString(nextToken)
	if decodeErr != nil {
		errs = append(errs, domain.FieldError{Field: "next_token", Message: "inválido"})
	}

	if len(errs) > 0 {
		return EventPage{}, &domain.ValidationError{Errors: errs}
	}

	events, next, err := s.repo.ListByDeveloper(ctx, developerID, limit, string(cursor))
	if errors.Is(err, domain.ErrInvalidCursor) {
		return EventPage{}, domain.Invalid("next_token", "inválido")
	}
	if err != nil {
		return EventPage{}, fmt.Errorf("listar eventos de %s: %w", developerID, err)
	}

	// Sem token e sem eventos: o developer não tem dados. Com token, uma
	// página vazia é só o fim da lista.
	if len(events) == 0 && nextToken == "" {
		return EventPage{}, domain.ErrNotFound
	}
	if events == nil {
		events = []domain.Event{} // serializa como [] e não null
	}

	page := EventPage{Items: events}
	if next != "" {
		page.NextToken = base64.RawURLEncoding.EncodeToString([]byte(next))
	}
	return page, nil
}

// MonthlySummary usa o mês corrente (UTC, pelo relógio injetado) quando month
// vem vazio. Responde ErrNotFound só se o developer não tem nenhum evento: um
// mês sem uso de um developer conhecido é um resumo zerado, não um 404.
func (s *Service) MonthlySummary(ctx context.Context, developerID, month string) (domain.Summary, error) {
	developerID = strings.TrimSpace(developerID)
	var errs []domain.FieldError
	if developerID == "" {
		errs = append(errs, errDeveloperRequired)
	}
	if month == "" {
		month = s.clock().UTC().Format(monthLayout)
	}
	if _, err := time.Parse(monthLayout, month); err != nil {
		errs = append(errs, domain.FieldError{Field: "month", Message: "deve estar no formato AAAA-MM, ex.: 2026-12"})
	}
	if len(errs) > 0 {
		return domain.Summary{}, &domain.ValidationError{Errors: errs}
	}

	events, err := s.repo.ListByDeveloperInMonth(ctx, developerID, month)
	if err != nil {
		return domain.Summary{}, fmt.Errorf("buscar eventos de %s em %s: %w", developerID, month, err)
	}

	if len(events) == 0 {
		latest, _, err := s.repo.ListByDeveloper(ctx, developerID, 1, "")
		if err != nil {
			return domain.Summary{}, fmt.Errorf("verificar se %s tem eventos: %w", developerID, err)
		}
		if len(latest) == 0 {
			return domain.Summary{}, domain.ErrNotFound
		}
	}

	return domain.Summarize(developerID, month, events), nil
}

// SquadOverview monta o resumo do mês de todos os developers conhecidos.
//
// Hoje são N+1 consultas: uma para listar e uma de mês por developer. Para a
// ordem de grandeza de uma squad isso é aceitável, e tem a vantagem de nada
// ficar guardado derivado — o número sempre vem dos eventos. Para milhares de
// pessoas, o caminho é um agregado mensal (PK = ORG#<mês>) atualizado com ADD
// na mesma transação da escrita, e aí o resumo vira uma Query só. Está escrito
// em docs/PAINEL-ADMIN.md.
//
// Um developer registrado sem eventos no mês entra na lista zerado, em vez de
// sumir: quem olha o painel quer saber que ele existe e não consumiu.
func (s *Service) SquadOverview(ctx context.Context, month, limitParam, nextToken string) (domain.SquadSummary, string, error) {
	var errs []domain.FieldError
	if month == "" {
		month = s.clock().UTC().Format(monthLayout)
	}
	if _, err := time.Parse(monthLayout, month); err != nil {
		errs = append(errs, domain.FieldError{Field: "month", Message: "deve estar no formato AAAA-MM, ex.: 2026-12"})
	}

	limit, err := parseLimit(limitParam)
	if err != nil {
		errs = append(errs, domain.FieldError{Field: "limit", Message: err.Error()})
	}

	cursor, decodeErr := base64.RawURLEncoding.DecodeString(nextToken)
	if decodeErr != nil {
		errs = append(errs, domain.FieldError{Field: "next_token", Message: "inválido"})
	}

	if len(errs) > 0 {
		return domain.SquadSummary{}, "", &domain.ValidationError{Errors: errs}
	}

	ids, next, err := s.repo.ListDevelopers(ctx, limit, string(cursor))
	if err != nil {
		return domain.SquadSummary{}, "", fmt.Errorf("listar developers: %w", err)
	}

	summaries := make([]domain.Summary, 0, len(ids))
	for _, id := range ids {
		events, err := s.repo.ListByDeveloperInMonth(ctx, id, month)
		if err != nil {
			return domain.SquadSummary{}, "", fmt.Errorf("buscar eventos de %s em %s: %w", id, month, err)
		}
		summaries = append(summaries, domain.Summarize(id, month, events))
	}

	var encoded string
	if next != "" {
		encoded = base64.RawURLEncoding.EncodeToString([]byte(next))
	}
	return domain.SummarizeSquad(month, summaries), encoded, nil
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
