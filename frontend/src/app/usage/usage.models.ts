// Espelham exatamente os contratos JSON da API (snake_case incluso).

export type Tool = 'devin' | 'copilot' | 'bedrock';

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
  events: UsageEvent[];
  next_token?: string;
}

export interface ToolSummary {
  tool: Tool;
  events: number;
  quantity: number;
  cost_usd: number;
}

export interface MonthlySummary {
  developer_id: string;
  month: string;
  total_events: number;
  total_quantity: number;
  total_cost_usd: number;
  by_tool: ToolSummary[];
}

export interface ApiFieldError {
  field?: string;
  message: string;
}

export interface ApiErrorBody {
  errors: ApiFieldError[];
}
