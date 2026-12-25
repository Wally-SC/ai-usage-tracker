import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { formatDateTime, formatMonthLabel, formatNumber, formatUsd } from './format';
import { MonthlySummary, TOOLS } from './usage.models';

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
        <li class="card" [class.highlight]="card.highlight">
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
      margin-bottom: 0.85rem;
      padding: 0 0.15rem;
    }
    h2 {
      margin: 0;
      font-size: 1.1rem;
      color: var(--itau-blue-deep);
    }
    /*
      Sem text-transform: capitalize. Em pt-BR ele capitalizava cada palavra
      do mês ("Dezembro De 2026"); quem capitaliza só a inicial é
      formatMonthLabel.
    */
    .context {
      margin: 0;
      font-size: 0.875rem;
      color: var(--text-muted);
    }
    .context strong {
      color: var(--itau-blue);
    }
    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(12.5rem, 1fr));
      gap: 1.1rem;
      list-style: none;
      padding: 0;
      margin: 0;
    }
    .card {
      background: var(--bg-surface);
      border: 1px solid var(--border-soft);
      border-top: 3px solid var(--itau-blue);
      border-radius: 16px;
      padding: 1.25rem 1.35rem;
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      box-shadow: 0 4px 14px rgba(16, 27, 51, 0.04);
    }
    .card.highlight {
      border-top-color: var(--itau-orange);
      background: linear-gradient(180deg, #fffaf5 0%, #ffffff 42%);
    }
    .card-label {
      color: var(--text-muted);
      font-size: 0.8125rem;
      font-weight: 600;
    }
    .card-value {
      font-size: 1.7rem;
      line-height: 1.2;
      color: var(--itau-blue-deep);
      font-variant-numeric: tabular-nums;
    }
    .card-detail {
      color: var(--text-muted);
      font-size: 0.8rem;
    }
  `,
})
export class SummaryCards {
  readonly summary = input.required<MonthlySummary>();

  protected readonly monthLabel = computed(() => formatMonthLabel(this.summary().month));

  protected readonly cards = computed(() => {
    const s = this.summary();
    const activeTools = TOOLS.filter((tool) => s.by_tool[tool].events > 0).length;
    const avgCost = s.total_events > 0 ? formatUsd(s.total_cost_usd / s.total_events) : formatUsd(0);

    return [
      {
        label: 'Custo total',
        value: formatUsd(s.total_cost_usd),
        detail: s.total_events > 0 ? `Média de ${avgCost} por evento` : 'Sem custos no mês',
        highlight: true,
      },
      {
        label: 'Eventos',
        value: formatNumber(s.total_events),
        detail: `${activeTools} de ${TOOLS.length} ferramentas ativas`,
        highlight: false,
      },
      {
        // Não há card de quantidade total: somaria ACUs, requisições e tokens.
        label: 'Última atividade',
        value: s.last_activity ? formatDateTime(s.last_activity) : 'Sem atividade no mês',
        detail: 'Evento mais recente do mês',
        highlight: false,
      },
    ];
  });
}
