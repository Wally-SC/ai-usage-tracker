package domain_test

import (
	"fmt"
	"testing"

	"aiusage/internal/domain"
)

func TestSummarizeSquad(t *testing.T) {
	t.Run("soma custo e eventos e ordena por custo decrescente", func(t *testing.T) {
		got := domain.SummarizeSquad("2026-12", []domain.Summary{
			{DeveloperID: "alice", TotalCostUSD: domain.MicroUSDFromFloat(1), TotalEvents: 2},
			{DeveloperID: "bob", TotalCostUSD: domain.MicroUSDFromFloat(3), TotalEvents: 1},
			{DeveloperID: "carol", TotalCostUSD: domain.MicroUSDFromFloat(2), TotalEvents: 5},
		})

		if got.TotalCostUSD != domain.MicroUSDFromFloat(6) || got.TotalEvents != 8 {
			t.Errorf("totais = %v / %d, quer 6 usd e 8 eventos", got.TotalCostUSD, got.TotalEvents)
		}
		if order := order(got); fmt.Sprint(order) != "[bob carol alice]" {
			t.Errorf("ordem = %v, quer [bob carol alice]", order)
		}
	})

	t.Run("empate no custo desempata pelo developer_id", func(t *testing.T) {
		got := domain.SummarizeSquad("2026-12", []domain.Summary{
			{DeveloperID: "zoe", TotalCostUSD: domain.MicroUSDFromFloat(1)},
			{DeveloperID: "adam", TotalCostUSD: domain.MicroUSDFromFloat(1)},
		})
		if order := order(got); fmt.Sprint(order) != "[adam zoe]" {
			t.Errorf("ordem = %v, quer [adam zoe]", order)
		}
	})

	t.Run("sem developers devolve lista vazia, não nula", func(t *testing.T) {
		got := domain.SummarizeSquad("2026-12", nil)
		if got.Developers == nil || len(got.Developers) != 0 || got.TotalEvents != 0 {
			t.Errorf("resumo = %+v, quer lista vazia e zeros", got)
		}
	})
}

func order(s domain.SquadSummary) []string {
	out := make([]string, len(s.Developers))
	for i, d := range s.Developers {
		out[i] = d.DeveloperID
	}
	return out
}
