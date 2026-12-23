import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { formatMonthLabel, formatNumber, formatUsd } from './format';
import { MonthlySummary } from './usage.models';

@Component({
  selector: 'app-summary-cards',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="summary-header">
      <h2>Resumo mensal</h2>
      <p class="context">
        <strong>{{ summary().developer_id }}</strong> · {{ monthLabel() }}
      </p>
    </div>
    <ul class="cards" aria-label="Resumo do mês">
      @for (card of cards(); track card.label) {
        <li class="card">
          <span class="card-label">{{ card.label }}</span>
          <strong class="card-value">{{ card.value }}</strong>
          <span class="card-detail">{{ card.detail }}</span>
        </li>
      }
    </ul>
  `,
  styles: `
    .summary-header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: 0.5rem;
      margin-bottom: 0.75rem;
    }
    h2 {
      margin: 0;
      font-size: 1.05rem;
      color: #0f172a;
    }
    .context {
      margin: 0;
      font-size: 0.875rem;
      color: #475569;
      text-transform: capitalize;
    }
    .context strong {
      text-transform: none;
      color: #0f172a;
    }
    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
      gap: 1rem;
      list-style: none;
      padding: 0;
      margin: 0;
    }
    .card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1.1rem 1.2rem;
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
    }
    .card-label {
      color: #475569;
      font-size: 0.8125rem;
      font-weight: 500;
    }
    .card-value {
      font-size: 1.6rem;
      line-height: 1.2;
      color: #0f172a;
      font-variant-numeric: tabular-nums;
    }
    .card-detail {
      color: #64748b;
      font-size: 0.78rem;
    }
  `,
})
export class SummaryCards {
  readonly summary = input.required<MonthlySummary>();

  protected readonly monthLabel = computed(() => formatMonthLabel(this.summary().month));

  protected readonly cards = computed(() => {
    const s = this.summary();
    const activeTools = s.by_tool.filter((t) => t.events > 0).length;
    const avgCost = s.total_events > 0 ? formatUsd(s.total_cost_usd / s.total_events) : formatUsd(0);

    return [
      {
        label: 'Custo total',
        value: formatUsd(s.total_cost_usd),
        detail: s.total_events > 0 ? `Média de ${avgCost} por evento` : 'Sem custos no mês',
      },
      {
        label: 'Eventos',
        value: formatNumber(s.total_events),
        detail: `${activeTools} de ${s.by_tool.length} ferramentas ativas`,
      },
      {
        label: 'Quantidade',
        value: formatNumber(s.total_quantity),
        detail: 'Tokens, requisições ou sessões',
      },
    ];
  });
}
