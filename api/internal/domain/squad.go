package domain

import (
	"cmp"
	"slices"
)

// SquadSummary é o resumo do mês para todo mundo: o total da squad e uma linha
// por developer, reaproveitando o mesmo Summary da tela individual.
type SquadSummary struct {
	Month        string    `json:"month"`
	TotalCostUSD MicroUSD  `json:"total_cost_usd"`
	TotalEvents  int       `json:"total_events"`
	Developers   []Summary `json:"developers"`
}

// SummarizeSquad soma os resumos e os ordena por custo decrescente, com o
// developer_id como desempate para a ordem ser estável entre chamadas.
//
// Quantidades não são somadas entre developers pelo mesmo motivo de sempre:
// ACUs, requisições e tokens não compartilham unidade. Só custo e eventos
// somam.
func SummarizeSquad(month string, perDeveloper []Summary) SquadSummary {
	out := SquadSummary{Month: month, Developers: perDeveloper}
	if out.Developers == nil {
		out.Developers = []Summary{} // serializa como [] e não null
	}

	for _, s := range out.Developers {
		out.TotalCostUSD += s.TotalCostUSD
		out.TotalEvents += s.TotalEvents
	}

	slices.SortFunc(out.Developers, func(a, b Summary) int {
		if c := cmp.Compare(b.TotalCostUSD, a.TotalCostUSD); c != 0 {
			return c
		}
		return cmp.Compare(a.DeveloperID, b.DeveloperID)
	})
	return out
}
