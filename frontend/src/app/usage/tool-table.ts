import { Component, computed, input } from '@angular/core';

import { formatNumber, formatUsd, toolLabel } from './format';
import { ToolSummary } from './usage.models';

@Component({
  selector: 'app-tool-table',
  template: `
    @if (hasUsage()) {
      <table>
        <caption>Uso por ferramenta</caption>
        <thead>
          <tr>
            <th scope="col">Ferramenta</th>
            <th scope="col" class="num">Eventos</th>
            <th scope="col" class="num">Quantidade</th>
            <th scope="col" class="num">Custo</th>
          </tr>
        </thead>
        <tbody>
          @for (row of rows(); track row.tool) {
            <tr>
              <th scope="row">{{ row.label }}</th>
              <td class="num">{{ row.events }}</td>
              <td class="num">{{ row.quantity }}</td>
              <td class="num">{{ row.cost }}</td>
            </tr>
          }
        </tbody>
      </table>
    } @else {
      <p class="muted">Nenhum uso registrado neste mês.</p>
    }
  `,
  styles: `
    table { width: 100%; border-collapse: collapse; background: #fff; }
    caption { text-align: left; font-weight: 600; padding-bottom: .5rem; }
    th, td { padding: .5rem .75rem; border-bottom: 1px solid #eaecf0; text-align: left; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .muted { color: #475467; }
  `,
})
export class ToolTable {
  readonly byTool = input.required<ToolSummary[]>();

  protected readonly hasUsage = computed(() => this.byTool().some((t) => t.events > 0));

  protected readonly rows = computed(() =>
    this.byTool().map((t) => ({
      tool: t.tool,
      label: toolLabel(t.tool),
      events: formatNumber(t.events),
      quantity: formatNumber(t.quantity),
      cost: formatUsd(t.cost_usd),
    })),
  );
}
