import { Tool } from './usage.models';

const usd = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const monthYear = new Intl.DateTimeFormat('pt-BR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const toolLabels: Record<Tool, string> = {
  devin: 'Devin',
  copilot: 'Copilot',
  bedrock: 'Bedrock',
};

export const formatUsd = (value: number): string => usd.format(value);
export const formatNumber = (value: number): string => number.format(value);
export const formatPercent = (ratio: number): string => percent.format(ratio);
export const formatDateTime = (iso: string): string => dateTime.format(new Date(iso));
export const toolLabel = (tool: Tool): string => toolLabels[tool];

// Cada ferramenta mede o consumo numa unidade própria; por isso quantidades
// de ferramentas diferentes nunca são somadas.
const toolUnits: Record<Tool, string> = {
  devin: 'ACUs',
  copilot: 'requisições',
  bedrock: 'tokens',
};

export const toolUnit = (tool: Tool): string => toolUnits[tool];
export const formatQuantity = (quantity: number, tool: Tool): string =>
  `${number.format(quantity)} ${toolUnits[tool]}`;

export const formatMonthLabel = (month: string): string => {
  const [year, m] = month.split('-').map(Number);
  if (!year || !m || m < 1 || m > 12) {
    return month;
  }
  return monthYear.format(new Date(Date.UTC(year, m - 1, 1)));
};

// currentMonth devolve "AAAA-MM" em UTC, o mesmo critério de mês da API.
export const currentMonth = (now: Date): string => now.toISOString().slice(0, 7);

export const toLocalDateTimeInput = (date: Date): string => {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
};
