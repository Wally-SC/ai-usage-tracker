package service

import "testing"

func TestSummarize(t *testing.T) {
	events := []Event{
		{Tool: ToolCopilot, Quantity: 10, CostUSD: 0.1},
		{Tool: ToolCopilot, Quantity: 5, CostUSD: 0.2},
		{Tool: ToolBedrock, Quantity: 1500, CostUSD: 1.25},
	}

	s := Summarize("alice", "2026-12", events)

	if s.DeveloperID != "alice" || s.Month != "2026-12" {
		t.Errorf("identificação = %q/%q", s.DeveloperID, s.Month)
	}
	if s.TotalEvents != 3 || s.TotalQuantity != 1515 || s.TotalCostUSD != 1.55 {
		t.Errorf("totais = %d eventos, %v quantity, %v usd; quer 3, 1515, 1.55",
			s.TotalEvents, s.TotalQuantity, s.TotalCostUSD)
	}

	want := []ToolSummary{
		{Tool: ToolDevin},
		// 0.1 + 0.2 em float dá 0.30000000000000004; o resumo deve mostrar 0.3.
		{Tool: ToolCopilot, Events: 2, Quantity: 15, CostUSD: 0.3},
		{Tool: ToolBedrock, Events: 1, Quantity: 1500, CostUSD: 1.25},
	}
	if len(s.ByTool) != len(want) {
		t.Fatalf("by_tool tem %d itens, quer %d", len(s.ByTool), len(want))
	}
	for i := range want {
		if s.ByTool[i] != want[i] {
			t.Errorf("by_tool[%d] = %+v, quer %+v", i, s.ByTool[i], want[i])
		}
	}
}

func TestSummarizeSemEventos(t *testing.T) {
	s := Summarize("alice", "2026-11", nil)

	if s.TotalEvents != 0 || s.TotalQuantity != 0 || s.TotalCostUSD != 0 {
		t.Errorf("totais deveriam ser zero: %+v", s)
	}
	if len(s.ByTool) != 3 {
		t.Errorf("by_tool deve listar as 3 ferramentas mesmo zeradas, veio %d", len(s.ByTool))
	}
}
