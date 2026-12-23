package domain

import (
	"math"
	"time"
)

// ToolSummary é o consumo de uma ferramenta no mês. Não existe total de
// quantity no resumo geral de propósito: cada ferramenta mede numa unidade
// (devin = ACUs, copilot = requisições, bedrock = tokens), e somar unidades
// diferentes não tem significado.
type ToolSummary struct {
	Quantity float64  `json:"quantity"`
	CostUSD  MicroUSD `json:"cost_usd"`
	Events   int      `json:"events"`
}

type Summary struct {
	DeveloperID  string               `json:"developer_id"`
	Month        string               `json:"month"`
	TotalCostUSD MicroUSD             `json:"total_cost_usd"`
	TotalEvents  int                  `json:"total_events"`
	ByTool       map[Tool]ToolSummary `json:"by_tool"`
	// LastActivity é o evento mais recente dentro do mês, em UTC; nil (null
	// no JSON) quando o mês não tem eventos.
	LastActivity *time.Time `json:"last_activity"`
}

// Summarize agrega os eventos de um mês. Custos são somados em micro-USD
// (inteiro, exato). As três ferramentas sempre aparecem em by_tool, mesmo
// zeradas, para o contrato ser estável.
func Summarize(developerID, month string, events []Event) Summary {
	s := Summary{DeveloperID: developerID, Month: month, ByTool: make(map[Tool]ToolSummary, len(Tools))}
	for _, t := range Tools {
		s.ByTool[t] = ToolSummary{}
	}

	for _, e := range events {
		ts, ok := s.ByTool[e.Tool]
		if !ok {
			continue // só entra no banco evento validado, então isto não deve ocorrer
		}
		ts.Events++
		ts.Quantity += e.Quantity
		ts.CostUSD += e.CostUSD
		s.ByTool[e.Tool] = ts

		s.TotalEvents++
		s.TotalCostUSD += e.CostUSD
		if s.LastActivity == nil || e.Timestamp.After(*s.LastActivity) {
			latest := e.Timestamp.UTC()
			s.LastActivity = &latest
		}
	}

	for tool, ts := range s.ByTool {
		ts.Quantity = round6(ts.Quantity)
		s.ByTool[tool] = ts
	}
	return s
}

// round6 remove o erro acumulado de float na soma de quantity (que pode ser
// fracionária, como ACUs do Devin). Custos não precisam: já são inteiros.
func round6(v float64) float64 {
	return math.Round(v*1e6) / 1e6
}
