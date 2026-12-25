package domain

import (
	"errors"
	"math"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

type Tool string

const (
	ToolDevin   Tool = "devin"
	ToolCopilot Tool = "copilot"
	ToolBedrock Tool = "bedrock"
)

// Tools lista as ferramentas aceitas, na ordem em que o resumo as apresenta.
var Tools = []Tool{ToolDevin, ToolCopilot, ToolBedrock}

// Limites de entrada. Sem eles, valores extremos passam pela validação e só
// quebram no banco: a partition key é DEV#<developer_id> e o DynamoDB limita
// partition key a 2048 bytes, e o tipo Number vai no máximo até ~9,99e125.
// Validar aqui devolve 400 junto com os demais erros, em vez de 500.
const (
	MaxDeveloperIDLen = 100
	MaxQuantity       = 1e12
)

type Event struct {
	EventID     string    `json:"event_id"`
	DeveloperID string    `json:"developer_id"`
	Tool        Tool      `json:"tool"`
	Quantity    float64   `json:"quantity"`
	CostUSD     MicroUSD  `json:"cost_usd"`
	Timestamp   time.Time `json:"timestamp"`
}

// EventInput é o evento como chegou do cliente, ainda não validado.
// Quantity e CostUSD são ponteiros para diferenciar "ausente" de "zero".
type EventInput struct {
	EventID     string   `json:"event_id"`
	DeveloperID string   `json:"developer_id"`
	Tool        string   `json:"tool"`
	Quantity    *float64 `json:"quantity"`
	CostUSD     *float64 `json:"cost_usd"`
	Timestamp   string   `json:"timestamp"`

	// TypeErrors traz campos que vieram com o tipo JSON errado. Eles são
	// reportados como estão, sem gerar um segundo erro para o mesmo campo.
	TypeErrors []FieldError `json:"-"`
}

var (
	ErrNotFound      = errors.New("developer sem eventos")
	ErrDuplicate     = errors.New("event_id já registrado")
	ErrInvalidCursor = errors.New("cursor de paginação inválido")
)

type FieldError struct {
	Field   string `json:"field,omitempty"`
	Message string `json:"message"`
}

// ValidationError carrega todos os erros de entrada encontrados, não só o primeiro.
type ValidationError struct {
	Errors []FieldError
}

func (e *ValidationError) Error() string {
	parts := make([]string, len(e.Errors))
	for i, fe := range e.Errors {
		parts[i] = fe.Field + ": " + fe.Message
	}
	return "entrada inválida: " + strings.Join(parts, "; ")
}

// Invalid monta um ValidationError de um campo só.
func Invalid(field, message string) *ValidationError {
	return &ValidationError{Errors: []FieldError{{Field: field, Message: message}}}
}

var uuidPattern = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// ValidateEvent confere todas as regras e devolve todos os erros de uma vez.
// O event_id vai para minúsculas para que a mesma UUID em caixa diferente
// conte como duplicada.
func ValidateEvent(in EventInput, now time.Time) (Event, []FieldError) {
	errs := append([]FieldError(nil), in.TypeErrors...)
	add := func(field, message string) {
		for _, fe := range errs {
			if fe.Field == field {
				return
			}
		}
		errs = append(errs, FieldError{Field: field, Message: message})
	}

	e := Event{
		EventID:     strings.ToLower(in.EventID),
		DeveloperID: strings.TrimSpace(in.DeveloperID),
		Tool:        Tool(in.Tool),
	}

	if !uuidPattern.MatchString(e.EventID) {
		add("event_id", "deve ser um UUID válido")
	}
	switch {
	case e.DeveloperID == "":
		add("developer_id", "é obrigatório")
	case utf8.RuneCountInString(e.DeveloperID) > MaxDeveloperIDLen:
		add("developer_id", "deve ter no máximo 100 caracteres")
	}
	if !isKnownTool(e.Tool) {
		add("tool", "deve ser um de: devin, copilot, bedrock")
	}

	switch {
	case in.Quantity == nil:
		add("quantity", "é obrigatório")
	case isNotFinite(*in.Quantity):
		add("quantity", "deve ser um número finito")
	case *in.Quantity <= 0:
		add("quantity", "deve ser maior que 0")
	case *in.Quantity > MaxQuantity:
		add("quantity", "deve ser no máximo 1000000000000")
	default:
		e.Quantity = *in.Quantity
	}

	switch {
	case in.CostUSD == nil:
		add("cost_usd", "é obrigatório")
	case isNotFinite(*in.CostUSD):
		add("cost_usd", "deve ser um número finito")
	case *in.CostUSD < 0:
		add("cost_usd", "não pode ser negativo")
	case *in.CostUSD > MaxCostUSD:
		add("cost_usd", "deve ser no máximo 1000000000")
	default:
		e.CostUSD = MicroUSDFromFloat(*in.CostUSD)
	}

	ts, err := time.Parse(time.RFC3339, in.Timestamp)
	switch {
	case in.Timestamp == "":
		add("timestamp", "é obrigatório")
	case err != nil:
		add("timestamp", "deve estar em ISO-8601 com fuso, ex.: 2026-12-01T10:00:00Z")
	case ts.After(now):
		add("timestamp", "não pode estar no futuro")
	default:
		e.Timestamp = ts.UTC()
	}

	return e, errs
}

// isNotFinite pega NaN e ±Inf. O JSON não representa esses valores, mas quem
// chama ValidateEvent direto em Go pode passá-los, e NaN escaparia das
// comparações (NaN <= 0 é falso).
func isNotFinite(v float64) bool {
	return math.IsNaN(v) || math.IsInf(v, 0)
}

func isKnownTool(t Tool) bool {
	for _, known := range Tools {
		if t == known {
			return true
		}
	}
	return false
}
