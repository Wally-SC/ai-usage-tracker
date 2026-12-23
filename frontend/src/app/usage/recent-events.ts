import { Component, computed, input } from '@angular/core';

import { formatDateTime, formatNumber, formatUsd, toolLabel } from './format';
import { UsageEvent } from './usage.models';

@Component({
  selector: 'app-recent-events',
  template: `
    <table>
      <caption>Eventos recentes</caption>
      <thead>
        <tr>
          <th scope="col">Data</th>
          <th scope="col">Ferramenta</th>
          <th scope="col" class="num">Quantidade</th>
          <th scope="col" class="num">Custo</th>
        </tr>
      </thead>
      <tbody>
        @for (row of rows(); track row.id) {
          <tr>
            <td>{{ row.when }}</td>
            <td>{{ row.tool }}</td>
            <td class="num">{{ row.quantity }}</td>
            <td class="num">{{ row.cost }}</td>
          </tr>
        }
      </tbody>
    </table>
  `,
  styles: `
    table { width: 100%; border-collapse: collapse; background: #fff; }
    caption { text-align: left; font-weight: 600; padding-bottom: .5rem; }
    th, td { padding: .5rem .75rem; border-bottom: 1px solid #eaecf0; text-align: left; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
  `,
})
export class RecentEvents {
  readonly events = input.required<UsageEvent[]>();

  protected readonly rows = computed(() =>
    this.events().map((e) => ({
      id: e.event_id,
      when: formatDateTime(e.timestamp),
      tool: toolLabel(e.tool),
      quantity: formatNumber(e.quantity),
      cost: formatUsd(e.cost_usd),
    })),
  );
}
