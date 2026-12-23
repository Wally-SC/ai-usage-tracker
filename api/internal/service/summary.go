package service

import "math"

type ToolSummary struct {
	Tool     Tool    `json:"tool"`
	Events   int     `json:"events"`
	Quantity float64 `json:"quantity"`
	CostUSD  float64 `json:"cost_usd"`
}

type Summary struct {
	DeveloperID   string        `json:"developer_id"`
	Month         string        `json:"month"`
	TotalEvents   int           `json:"total_events"`
	TotalQuantity float64       `json:"total_quantity"`
	TotalCostUSD  float64       `json:"total_cost_usd"`
	ByTool        []ToolSummary `json:"by_tool"`
}

// Summarize soma os eventos por ferramenta e no total. As três ferramentas
// sempre aparecem em by_tool, mesmo zeradas, para o contrato ser estável.
func Summarize(developerID, month string, events []Event) Summary {
	s := Summary{DeveloperID: developerID, Month: month, ByTool: make([]ToolSummary, len(Tools))}
	byTool := make(map[Tool]*ToolSummary, len(Tools))
	for i, t := range Tools {
		s.ByTool[i].Tool = t
		byTool[t] = &s.ByTool[i]
	}

	for _, e := range events {
		ts, ok := byTool[e.Tool]
		if !ok {
			continue // só entra no banco evento validado, então isto não deve ocorrer
		}
		ts.Events++
		ts.Quantity += e.Quantity
		ts.CostUSD += e.CostUSD
	}

	for i := range s.ByTool {
		ts := &s.ByTool[i]
		ts.Quantity = round6(ts.Quantity)
		ts.CostUSD = round6(ts.CostUSD)
		s.TotalEvents += ts.Events
		s.TotalQuantity += ts.Quantity
		s.TotalCostUSD += ts.CostUSD
	}
	s.TotalQuantity = round6(s.TotalQuantity)
	s.TotalCostUSD = round6(s.TotalCostUSD)
	return s
}

// round6 remove o erro acumulado de float (0.1 + 0.2 = 0.30000000000000004).
// Seis casas bastam para valores em dólar.
func round6(v float64) float64 {
	return math.Round(v*1e6) / 1e6
}
