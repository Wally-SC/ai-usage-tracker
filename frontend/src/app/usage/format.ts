import { Tool } from './usage.models';

const usd = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

const toolLabels: Record<Tool, string> = {
  devin: 'Devin',
  copilot: 'Copilot',
  bedrock: 'Bedrock',
};

export const formatUsd = (value: number): string => usd.format(value);
export const formatNumber = (value: number): string => number.format(value);
export const formatDateTime = (iso: string): string => dateTime.format(new Date(iso));
export const toolLabel = (tool: Tool): string => toolLabels[tool];

// currentMonth devolve "AAAA-MM" em UTC, o mesmo critério de mês da API.
export const currentMonth = (now: Date): string => now.toISOString().slice(0, 7);
