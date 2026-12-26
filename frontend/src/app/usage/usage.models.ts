// Espelham exatamente os contratos JSON da API (snake_case incluso).

export type Tool = 'devin' | 'copilot' | 'bedrock';

// Ordem de exibição das ferramentas (a API devolve by_tool como objeto).
export const TOOLS: readonly Tool[] = ['devin', 'copilot', 'bedrock'];

export interface UsageEvent {
  event_id: string;
  developer_id: string;
  tool: Tool;
  quantity: number;
  cost_usd: number;
  timestamp: string;
}

export interface CreateEventRequest {
  event_id: string;
  developer_id: string;
  tool: Tool;
  quantity: number;
  cost_usd: number;
  timestamp: string;
}

export interface EventPage {
  items: UsageEvent[];
  next_token?: string;
}

export interface ToolSummary {
  events: number;
  quantity: number;
  cost_usd: number;
}

export interface MonthlySummary {
  developer_id: string;
  month: string;
  total_cost_usd: number;
  total_events: number;
  // Sem total de quantity: cada ferramenta mede numa unidade diferente.
  by_tool: Record<Tool, ToolSummary>;
  // Evento mais recente do mês (UTC); null quando o mês não tem eventos.
  last_activity: string | null;
}

export interface ApiFieldError {
  field?: string;
  message: string;
}

export interface ApiErrorBody {
  errors: ApiFieldError[];
}

/** Resposta de GET /overview: o mês inteiro, de todos os developers. */
export interface SquadOverview {
  month: string;
  total_cost_usd: number;
  total_events: number;
  // Mesmo formato do resumo individual, uma linha por developer, já ordenado
  // por custo decrescente pela API.
  developers: MonthlySummary[];
  next_token?: string;
}
