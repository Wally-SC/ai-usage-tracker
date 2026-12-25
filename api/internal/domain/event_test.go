package domain

import (
	"math"
	"strings"
	"testing"
	"time"
)

var now = time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC)

func ptr(v float64) *float64 { return &v }

func validInput() EventInput {
	return EventInput{
		EventID:     "3f2b6c1e-8a4d-4e8b-9c1a-2b3c4d5e6f70",
		DeveloperID: "dev-123",
		Tool:        "copilot",
		Quantity:    ptr(10),
		CostUSD:     ptr(0.5),
		Timestamp:   "2026-12-10T09:30:00Z",
	}
}

func fields(errs []FieldError) []string {
	out := make([]string, len(errs))
	for i, e := range errs {
		out[i] = e.Field
	}
	return out
}

func TestValidateEvent(t *testing.T) {
	tests := []struct {
		name       string
		edit       func(*EventInput)
		wantFields []string
	}{
		{name: "evento válido", edit: func(*EventInput) {}},
		{name: "custo zero é permitido", edit: func(in *EventInput) { in.CostUSD = ptr(0) }},
		{name: "timestamp com fuso e fração", edit: func(in *EventInput) { in.Timestamp = "2026-12-10T06:30:00.123-03:00" }},
		{name: "timestamp exatamente agora", edit: func(in *EventInput) { in.Timestamp = now.Format(time.RFC3339) }},
		{name: "uuid inválido", edit: func(in *EventInput) { in.EventID = "123" }, wantFields: []string{"event_id"}},
		{name: "developer só com espaços", edit: func(in *EventInput) { in.DeveloperID = "   " }, wantFields: []string{"developer_id"}},
		{name: "ferramenta desconhecida", edit: func(in *EventInput) { in.Tool = "chatgpt" }, wantFields: []string{"tool"}},
		{name: "quantity zero", edit: func(in *EventInput) { in.Quantity = ptr(0) }, wantFields: []string{"quantity"}},
		{name: "quantity ausente", edit: func(in *EventInput) { in.Quantity = nil }, wantFields: []string{"quantity"}},
		{name: "custo negativo", edit: func(in *EventInput) { in.CostUSD = ptr(-0.01) }, wantFields: []string{"cost_usd"}},
		{name: "custo ausente", edit: func(in *EventInput) { in.CostUSD = nil }, wantFields: []string{"cost_usd"}},
		{name: "quantity NaN", edit: func(in *EventInput) { in.Quantity = ptr(math.NaN()) }, wantFields: []string{"quantity"}},
		{name: "quantity infinita", edit: func(in *EventInput) { in.Quantity = ptr(math.Inf(1)) }, wantFields: []string{"quantity"}},
		{name: "custo NaN", edit: func(in *EventInput) { in.CostUSD = ptr(math.NaN()) }, wantFields: []string{"cost_usd"}},
		{name: "custo -Inf", edit: func(in *EventInput) { in.CostUSD = ptr(math.Inf(-1)) }, wantFields: []string{"cost_usd"}},
		{name: "custo acima do teto", edit: func(in *EventInput) { in.CostUSD = ptr(MaxCostUSD + 1) }, wantFields: []string{"cost_usd"}},
		// Sem teto, estes dois passavam na validação e só quebravam no
		// DynamoDB: partition key acima de 2048 bytes e número acima de
		// ~9,99e125 são recusados pelo banco, o que viraria 500.
		{name: "developer_id no limite é permitido", edit: func(in *EventInput) { in.DeveloperID = strings.Repeat("d", MaxDeveloperIDLen) }},
		{name: "developer_id acima do limite", edit: func(in *EventInput) { in.DeveloperID = strings.Repeat("d", MaxDeveloperIDLen+1) }, wantFields: []string{"developer_id"}},
		{name: "developer_id longo com espaços é aparado antes de medir", edit: func(in *EventInput) {
			in.DeveloperID = "  " + strings.Repeat("d", MaxDeveloperIDLen) + "  "
		}},
		{name: "quantity no limite é permitida", edit: func(in *EventInput) { in.Quantity = ptr(MaxQuantity) }},
		{name: "quantity acima do limite", edit: func(in *EventInput) { in.Quantity = ptr(MaxQuantity * 10) }, wantFields: []string{"quantity"}},
		{name: "quantity 1e200", edit: func(in *EventInput) { in.Quantity = ptr(1e200) }, wantFields: []string{"quantity"}},
		{name: "timestamp sem fuso", edit: func(in *EventInput) { in.Timestamp = "2026-12-10 09:30:00" }, wantFields: []string{"timestamp"}},
		{name: "timestamp no futuro", edit: func(in *EventInput) { in.Timestamp = "2026-12-15T12:00:01Z" }, wantFields: []string{"timestamp"}},
		{
			name:       "acumula todos os erros",
			edit:       func(in *EventInput) { *in = EventInput{Quantity: ptr(-1), CostUSD: ptr(-1)} },
			wantFields: []string{"event_id", "developer_id", "tool", "quantity", "cost_usd", "timestamp"},
		},
		{
			name: "erro de tipo não duplica o campo",
			edit: func(in *EventInput) {
				in.Quantity = nil
				in.TypeErrors = []FieldError{{Field: "quantity", Message: "tipo inválido"}}
			},
			wantFields: []string{"quantity"},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in := validInput()
			tt.edit(&in)

			_, errs := ValidateEvent(in, now)

			got := fields(errs)
			if len(got) != len(tt.wantFields) {
				t.Fatalf("campos com erro = %v, quer %v", got, tt.wantFields)
			}
			for i := range got {
				if got[i] != tt.wantFields[i] {
					t.Fatalf("campos com erro = %v, quer %v", got, tt.wantFields)
				}
			}
		})
	}
}

func TestValidateEventNormaliza(t *testing.T) {
	in := validInput()
	in.EventID = "3F2B6C1E-8A4D-4E8B-9C1A-2B3C4D5E6F70"
	in.DeveloperID = "  dev-123  "
	in.CostUSD = ptr(28.13)
	// 22:30 de 30/11 em -03:00 já é dezembro em UTC: o mês do resumo segue o UTC.
	in.Timestamp = "2026-11-30T22:30:00-03:00"

	e, errs := ValidateEvent(in, now)

	if len(errs) != 0 {
		t.Fatalf("erros inesperados: %v", errs)
	}
	if e.EventID != "3f2b6c1e-8a4d-4e8b-9c1a-2b3c4d5e6f70" {
		t.Errorf("event_id = %q, quer minúsculo", e.EventID)
	}
	if e.DeveloperID != "dev-123" {
		t.Errorf("developer_id = %q, quer sem espaços", e.DeveloperID)
	}
	if e.CostUSD != 28_130_000 {
		t.Errorf("cost_usd = %d micro-USD, quer 28130000 (arredondado, não truncado)", e.CostUSD)
	}
	if want := time.Date(2026, 12, 1, 1, 30, 0, 0, time.UTC); !e.Timestamp.Equal(want) || e.Timestamp.Location() != time.UTC {
		t.Errorf("timestamp = %v, quer %v em UTC", e.Timestamp, want)
	}
}

func TestMicroUSD(t *testing.T) {
	tests := []struct {
		usd      float64
		micro    MicroUSD
		jsonText string
	}{
		{28.13, 28_130_000, "28.13"},
		{0.000001, 1, "0.000001"},
		{0, 0, "0"},
		{1.5, 1_500_000, "1.5"},
	}
	for _, tt := range tests {
		got := MicroUSDFromFloat(tt.usd)
		if got != tt.micro {
			t.Errorf("MicroUSDFromFloat(%v) = %d, quer %d", tt.usd, got, tt.micro)
		}
		if b, _ := got.MarshalJSON(); string(b) != tt.jsonText {
			t.Errorf("JSON de %d = %s, quer %s", got, b, tt.jsonText)
		}
	}
}
