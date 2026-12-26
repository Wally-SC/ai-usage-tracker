import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { formatNumber, formatPercent, formatQuantity, formatUsd, toolLabel } from './format';
import { Tool, TOOLS, ToolSummary } from './usage.models';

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
      background: var(--bg-surface);
      border: 1px solid var(--border-soft);
      border-radius: 16px;
      padding: 1.2rem 1.4rem;
      box-shadow: 0 4px 14px rgba(16, 27, 51, 0.04);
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
      font-weight: 700;
      font-size: 1.05rem;
      color: var(--itau-blue-deep);
      padding-bottom: 0.85rem;
    }
    th,
    td {
      padding: 0.8rem 0.85rem;
      border-bottom: 1px solid #edf1f7;
      text-align: left;
      white-space: nowrap;
    }
    tbody tr {
      transition: background-color 120ms ease;
    }
    tbody tr:hover {
      background: #f8fafd;
    }
    tbody tr:last-child th,
    tbody tr:last-child td {
      border-bottom: 0;
    }
    /* Sem caixa alta: o rótulo em versalete cansa e não acrescenta nada. */
    thead th {
      font-size: 0.8rem;
      color: var(--text-muted);
      font-weight: 600;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .cost {
      font-weight: 600;
      color: var(--itau-blue-deep);
    }
    .badge {
      display: inline-block;
      padding: 0.2rem 0.65rem;
      border-radius: 999px;
      font-size: 0.8125rem;
      font-weight: 600;
    }
    .badge.tool-copilot {
      background: #e6eefb;
      color: #003399;
    }
    .badge.tool-bedrock {
      background: #fff0e0;
      color: #b84f00;
    }
    .badge.tool-devin {
      background: #eaeaf8;
      color: #2c3282;
    }
    .share-col {
      min-width: 9.5rem;
    }
    .share-wrap {
      display: flex;
      align-items: center;
      gap: 0.65rem;
    }
    .bar {
      flex: 1;
      height: 0.5rem;
      background: #edf1f7;
      border-radius: 999px;
      overflow: hidden;
    }
    .bar-fill {
      display: block;
      height: 100%;
      border-radius: 999px;
      transition: width 200ms ease-out;
    }
    .bar-fill.tool-copilot {
      background: var(--itau-blue);
    }
    .bar-fill.tool-bedrock {
      background: var(--itau-orange);
    }
    .bar-fill.tool-devin {
      background: #464ec2;
    }
    .share-text {
      min-width: 3.1rem;
      text-align: right;
      font-size: 0.8125rem;
      color: var(--text-muted);
      font-weight: 500;
      font-variant-numeric: tabular-nums;
    }
    .empty-month {
      margin: 0;
      padding: 1.15rem 1.4rem;
      background: var(--bg-surface);
      border: 1px dashed #c8d4e8;
      border-radius: 16px;
      color: var(--text-muted);
    }
  `,
})
export class ToolTable {
  readonly byTool = input.required<Record<Tool, ToolSummary>>();

  // A API devolve um objeto; a tabela segue a ordem fixa de TOOLS.
  private readonly items = computed(() => TOOLS.map((tool) => ({ tool, ...this.byTool()[tool] })));

  protected readonly hasUsage = computed(() => this.items().some((t) => t.events > 0));

  protected readonly rows = computed(() => {
    const items = this.items();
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
        quantity: formatQuantity(t.quantity, t.tool),
        cost: formatUsd(t.cost_usd),
        sharePercent: Math.round(ratio * 1000) / 10,
        shareLabel: formatPercent(ratio),
      };
    });
  });
}
