package service

import (
	"math"
	"time"
)

// ToolSummary não tem total de quantity no resumo geral de propósito: cada
// ferramenta mede numa unidade (devin = ACUs, copilot = requisições,
// bedrock = tokens), e somar unidades diferentes não tem significado.
type ToolSummary struct {
	Events   int     `json:"events"`
	Quantity float64 `json:"quantity"`
	CostUSD  float64 `json:"cost_usd"`
}

type Summary struct {
	DeveloperID  string               `json:"developer_id"`
	Month        string               `json:"month"`
	TotalCostUSD float64              `json:"total_cost_usd"`
	TotalEvents  int                  `json:"total_events"`
	ByTool       map[Tool]ToolSummary `json:"by_tool"`
	// LastActivity é o evento mais recente dentro do mês; nil (null no JSON)
	// quando o mês não tem eventos.
	LastActivity *time.Time `json:"last_activity"`
}

// Summarize soma os eventos por ferramenta e no total. As três ferramentas
// sempre aparecem em by_tool, mesmo zeradas, para o contrato ser estável.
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

		if s.LastActivity == nil || e.Timestamp.After(*s.LastActivity) {
			latest := e.Timestamp.UTC()
			s.LastActivity = &latest
		}
	}

	for tool, ts := range s.ByTool {
		ts.Quantity = round6(ts.Quantity)
		ts.CostUSD = round6(ts.CostUSD)
		s.ByTool[tool] = ts
		s.TotalEvents += ts.Events
		s.TotalCostUSD += ts.CostUSD
	}
	s.TotalCostUSD = round6(s.TotalCostUSD)
	return s
}

// round6 remove o erro acumulado de float (0.1 + 0.2 = 0.30000000000000004).
// Seis casas bastam para valores em dólar.
func round6(v float64) float64 {
	return math.Round(v*1e6) / 1e6
}
