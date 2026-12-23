package domain

import (
	"encoding/json"
	"testing"
	"time"
)

func usd(v float64) MicroUSD { return MicroUSDFromFloat(v) }

func TestSummarize(t *testing.T) {
	latest := time.Date(2026, 12, 14, 23, 59, 59, 0, time.UTC)
	events := []Event{
		{Tool: ToolCopilot, Quantity: 10, CostUSD: usd(0.1), Timestamp: time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)},
		// Mesmo instante de "latest" expresso em -03:00: last_activity deve sair em UTC.
		{Tool: ToolCopilot, Quantity: 5, CostUSD: usd(0.2), Timestamp: latest.In(time.FixedZone("BRT", -3*3600))},
		{Tool: ToolBedrock, Quantity: 1500, CostUSD: usd(1.25), Timestamp: time.Date(2026, 12, 10, 12, 0, 0, 0, time.UTC)},
	}

	s := Summarize("dev-123", "2026-12", events)

	if s.DeveloperID != "dev-123" || s.Month != "2026-12" {
		t.Errorf("identificação = %q/%q", s.DeveloperID, s.Month)
	}
	if s.TotalEvents != 3 || s.TotalCostUSD != usd(1.55) {
		t.Errorf("totais = %d eventos e %v micro-USD; quer 3 e %v", s.TotalEvents, s.TotalCostUSD, usd(1.55))
	}

	want := map[Tool]ToolSummary{
		ToolDevin: {},
		// 0.1 + 0.2 em float dá 0.30000000000000004; em micro-USD é exato.
		ToolCopilot: {Events: 2, Quantity: 15, CostUSD: usd(0.3)},
		ToolBedrock: {Events: 1, Quantity: 1500, CostUSD: usd(1.25)},
	}
	if len(s.ByTool) != len(want) {
		t.Fatalf("by_tool tem %d ferramentas, quer %d", len(s.ByTool), len(want))
	}
	for tool, w := range want {
		if s.ByTool[tool] != w {
			t.Errorf("by_tool[%s] = %+v, quer %+v", tool, s.ByTool[tool], w)
		}
	}

	if s.LastActivity == nil || !s.LastActivity.Equal(latest) || s.LastActivity.Location() != time.UTC {
		t.Errorf("last_activity = %v, quer %v em UTC", s.LastActivity, latest)
	}
}

// Um milhão de micro-transações do Bedrock: em float a soma derivaria; em
// micro-USD ela é exata.
func TestSummarizeMicroTransacoesSemDeriva(t *testing.T) {
	const n = 1_000_000
	events := make([]Event, n)
	for i := range events {
		events[i] = Event{Tool: ToolBedrock, Quantity: 1, CostUSD: usd(0.000001)}
	}

	s := Summarize("dev-123", "2026-12", events)

	if s.TotalCostUSD != usd(1) || s.ByTool[ToolBedrock].CostUSD != usd(1) {
		t.Errorf("total = %v micro-USD; quer exatamente %v (1 USD)", s.TotalCostUSD, usd(1))
	}
}

func TestSummarizeSemEventos(t *testing.T) {
	s := Summarize("dev-123", "2026-11", nil)

	if s.TotalEvents != 0 || s.TotalCostUSD != 0 {
		t.Errorf("totais deveriam ser zero: %+v", s)
	}
	if len(s.ByTool) != 3 {
		t.Errorf("by_tool deve ter as 3 ferramentas mesmo zeradas, veio %d", len(s.ByTool))
	}
	if s.LastActivity != nil {
		t.Errorf("last_activity = %v, quer nil para mês vazio", s.LastActivity)
	}
}

// O contrato JSON é o que o frontend consome: by_tool é objeto com as 3
// chaves, custos saem em dólares, last_activity é null no mês vazio e não
// existe total de quantity (somaria ACUs, requisições e tokens).
func TestSummaryJSON(t *testing.T) {
	empty, err := json.Marshal(Summarize("dev-123", "2026-11", nil))
	if err != nil {
		t.Fatal(err)
	}
	var body map[string]json.RawMessage
	if err := json.Unmarshal(empty, &body); err != nil {
		t.Fatal(err)
	}
	if _, ok := body["total_quantity"]; ok {
		t.Error("total_quantity não deveria existir: somaria unidades diferentes")
	}
	if string(body["last_activity"]) != "null" {
		t.Errorf("last_activity = %s, quer null", body["last_activity"])
	}
	var byTool map[string]json.RawMessage
	if err := json.Unmarshal(body["by_tool"], &byTool); err != nil {
		t.Fatalf("by_tool deveria ser um objeto: %v", err)
	}
	for _, tool := range []string{"devin", "copilot", "bedrock"} {
		if _, ok := byTool[tool]; !ok {
			t.Errorf("by_tool sem a chave %q", tool)
		}
	}

	full, err := json.Marshal(Summarize("dev-123", "2026-12", []Event{
		{Tool: ToolDevin, Quantity: 12.5, CostUSD: usd(28.13), Timestamp: time.Date(2026, 12, 15, 10, 30, 0, 0, time.UTC)},
	}))
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(full, &body); err != nil {
		t.Fatal(err)
	}
	if got := string(body["total_cost_usd"]); got != "28.13" {
		t.Errorf("total_cost_usd = %s, quer 28.13 (dólares, não micro-USD)", got)
	}
}
