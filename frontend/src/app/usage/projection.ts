/**
 * Previsão de fechamento do mês.
 *
 * Projeta o custo do mês inteiro a partir do que já foi gasto, na proporção
 * dos dias decorridos. É uma regra de três simples, de propósito: qualquer
 * coisa mais esperta (média móvel, peso por dia útil) precisaria de histórico
 * que a tela não tem, e seria difícil de explicar para quem lê o número.
 *
 * Devolve null quando não há o que projetar:
 *   - mês já fechado: o total é o valor final, não uma previsão;
 *   - mês no futuro: não há dado;
 *   - nenhum custo até agora: projetar zero não informa nada.
 *
 * Tudo em UTC, igual ao resto do sistema, para a virada do mês não depender
 * do fuso de quem está olhando.
 */
export interface Projection {
  /** Custo projetado para o mês inteiro. */
  readonly projectedCostUsd: number;
  /** Dias já decorridos do mês, contando o dia corrente. */
  readonly daysElapsed: number;
  /** Dias do mês. */
  readonly daysInMonth: number;
}

const daysIn = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

export const projectMonthEnd = (
  totalCostUsd: number,
  month: string,
  now: Date,
): Projection | null => {
  const [year, m] = month.split('-').map(Number);
  if (!year || !m || m < 1 || m > 12) {
    return null;
  }
  if (totalCostUsd <= 0) {
    return null;
  }

  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;
  if (year !== currentYear || m !== currentMonth) {
    return null;
  }

  const daysElapsed = now.getUTCDate();
  const daysInMonth = daysIn(year, m);
  if (daysElapsed >= daysInMonth) {
    // Último dia do mês: o que está lá já é o fechamento.
    return null;
  }

  return {
    projectedCostUsd: (totalCostUsd * daysInMonth) / daysElapsed,
    daysElapsed,
    daysInMonth,
  };
};
