import { Component, computed, input } from '@angular/core';

import { formatNumber, formatUsd } from './format';
import { MonthlySummary } from './usage.models';

@Component({
  selector: 'app-summary-cards',
  template: `
    <ul class="cards" aria-label="Resumo do mês">
      @for (card of cards(); track card.label) {
        <li class="card">
          <span class="card-label">{{ card.label }}</span>
          <strong class="card-value">{{ card.value }}</strong>
        </li>
      }
    </ul>
  `,
  styles: `
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr)); gap: 1rem; list-style: none; padding: 0; margin: 0; }
    .card { background: #fff; border: 1px solid #d0d5dd; border-radius: 8px; padding: 1rem; display: flex; flex-direction: column; gap: .25rem; }
    .card-label { color: #475467; font-size: .875rem; }
    .card-value { font-size: 1.5rem; color: #101828; }
  `,
})
export class SummaryCards {
  readonly summary = input.required<MonthlySummary>();

  protected readonly cards = computed(() => {
    const s = this.summary();
    return [
      { label: 'Custo total', value: formatUsd(s.total_cost_usd) },
      { label: 'Eventos', value: formatNumber(s.total_events) },
      { label: 'Quantidade', value: formatNumber(s.total_quantity) },
    ];
  });
}
