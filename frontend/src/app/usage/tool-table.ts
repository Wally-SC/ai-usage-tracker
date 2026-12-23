import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { formatNumber, formatPercent, formatUsd, toolLabel } from './format';
import { ToolSummary } from './usage.models';

@Component({
  selector: 'app-tool-table',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (hasUsage()) {
      <div class="table-card">
        <div class="table-wrap">
          <table>
            <caption>Uso por ferramenta</caption>
            <thead>
              <tr>
                <th scope="col">Ferramenta</th>
                <th scope="col" class="num">Eventos</th>
                <th scope="col" class="num">Quantidade</th>
                <th scope="col" class="num">Custo</th>
                <th scope="col" class="share-col">Participação</th>
              </tr>
            </thead>
            <tbody>
              @for (row of rows(); track row.tool) {
                <tr>
                  <th scope="row">
                    <span class="badge" [class]="row.badgeClass">{{ row.label }}</span>
                  </th>
                  <td class="num">{{ row.events }}</td>
                  <td class="num">{{ row.quantity }}</td>
                  <td class="num cost">{{ row.cost }}</td>
                  <td class="share-cell">
                    <div class="share-wrap">
                      <div class="bar" aria-hidden="true">
                        <span class="bar-fill" [class]="row.badgeClass" [style.width.%]="row.sharePercent"></span>
                      </div>
                      <span class="share-text">{{ row.shareLabel }}</span>
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    } @else {
      <p class="empty-month">Nenhum uso registrado neste mês.</p>
    }
  `,
  styles: `
    .table-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1rem 1.2rem;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
    }
    .table-wrap {
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    caption {
      text-align: left;
      font-weight: 600;
      font-size: 1rem;
      color: #0f172a;
      padding-bottom: 0.75rem;
    }
    th,
    td {
      padding: 0.65rem 0.75rem;
      border-bottom: 1px solid #f1f5f9;
      text-align: left;
      white-space: nowrap;
    }
    tbody tr:last-child th,
    tbody tr:last-child td {
      border-bottom: 0;
    }
    thead th {
      font-size: 0.78rem;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: #64748b;
      font-weight: 600;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .cost {
      font-weight: 600;
      color: #0f172a;
    }
    .badge {
      display: inline-block;
      padding: 0.15rem 0.55rem;
      border-radius: 999px;
      font-size: 0.8125rem;
      font-weight: 600;
    }
    .badge.tool-devin {
      background: #ede9fe;
      color: #5b21b6;
    }
    .badge.tool-copilot {
      background: #dbeafe;
      color: #1e40af;
    }
    .badge.tool-bedrock {
      background: #fef3c7;
      color: #92400e;
    }
    .share-col {
      min-width: 9rem;
    }
    .share-wrap {
      display: flex;
      align-items: center;
      gap: 0.6rem;
    }
    .bar {
      flex: 1;
      height: 0.45rem;
      background: #f1f5f9;
      border-radius: 999px;
      overflow: hidden;
    }
    .bar-fill {
      display: block;
      height: 100%;
      border-radius: 999px;
      transition: width 180ms ease-out;
    }
    .bar-fill.tool-devin {
      background: #7c3aed;
    }
    .bar-fill.tool-copilot {
      background: #2563eb;
    }
    .bar-fill.tool-bedrock {
      background: #d97706;
    }
    .share-text {
      min-width: 3rem;
      text-align: right;
      font-size: 0.8125rem;
      color: #475569;
      font-variant-numeric: tabular-nums;
    }
    .empty-month {
      margin: 0;
      padding: 1rem 1.2rem;
      background: #ffffff;
      border: 1px dashed #cbd5e1;
      border-radius: 12px;
      color: #475569;
    }
  `,
})
export class ToolTable {
  readonly byTool = input.required<ToolSummary[]>();

  protected readonly hasUsage = computed(() => this.byTool().some((t) => t.events > 0));

  protected readonly rows = computed(() => {
    const items = this.byTool();
    const totalCost = items.reduce((sum, item) => sum + item.cost_usd, 0);
    const totalEvents = items.reduce((sum, item) => sum + item.events, 0);

    return items.map((t) => {
      const ratio =
        totalCost > 0
          ? t.cost_usd / totalCost
          : totalEvents > 0
            ? t.events / totalEvents
            : 0;

      return {
        tool: t.tool,
        label: toolLabel(t.tool),
        badgeClass: `tool-${t.tool}`,
        events: formatNumber(t.events),
        quantity: formatNumber(t.quantity),
        cost: formatUsd(t.cost_usd),
        sharePercent: Math.round(ratio * 1000) / 10,
        shareLabel: formatPercent(ratio),
      };
    });
  });
}
