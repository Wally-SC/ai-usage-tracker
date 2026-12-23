import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { LoadMoreState } from './dashboard-state';
import { formatDateTime, formatNumber, formatUsd, toolLabel } from './format';
import { UsageEvent } from './usage.models';

@Component({
  selector: 'app-recent-events',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="table-card">
      <div class="table-wrap">
        <table>
          <caption>
            Últimos eventos <span class="hint">(todos os meses · {{ countLabel() }})</span>
          </caption>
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
                <td>
                  <span class="badge" [class]="row.badgeClass">{{ row.tool }}</span>
                </td>
                <td class="num">{{ row.quantity }}</td>
                <td class="num cost">{{ row.cost }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      @if (loadMoreState().status === 'error') {
        <p class="load-error" role="alert">{{ loadMoreError() }}</p>
      }

      @if (hasMore()) {
        <div class="actions">
          <button
            type="button"
            class="load-more"
            [disabled]="isLoadingMore()"
            (click)="loadMore.emit()"
          >
            {{ isLoadingMore() ? 'Carregando mais…' : 'Carregar mais eventos' }}
          </button>
        </div>
      }
    </div>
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
    .hint {
      font-weight: 400;
      font-size: 0.875rem;
      color: #64748b;
    }
    th,
    td {
      padding: 0.65rem 0.75rem;
      border-bottom: 1px solid #f1f5f9;
      text-align: left;
      white-space: nowrap;
    }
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
    .load-error {
      margin: 0.75rem 0 0;
      padding: 0.6rem 0.85rem;
      background: #fef2f2;
      border: 1px solid #fecaca;
      border-radius: 8px;
      color: #991b1b;
      font-size: 0.875rem;
    }
    .actions {
      margin-top: 0.9rem;
      display: flex;
      justify-content: center;
    }
    .load-more {
      padding: 0.5rem 1.1rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #f8fafc;
      color: #0f172a;
      font: inherit;
      font-size: 0.875rem;
      font-weight: 500;
      cursor: pointer;
    }
    .load-more:hover:not(:disabled) {
      background: #f1f5f9;
      border-color: #94a3b8;
    }
    .load-more:disabled {
      opacity: 0.65;
      cursor: wait;
    }
    .load-more:focus-visible {
      outline: 3px solid #93c5fd;
      outline-offset: 2px;
    }
  `,
})
export class RecentEvents {
  readonly events = input.required<UsageEvent[]>();
  readonly hasMore = input(false);
  readonly loadMoreState = input<LoadMoreState>({ status: 'idle' });
  readonly loadMore = output<void>();

  protected readonly isLoadingMore = computed(() => this.loadMoreState().status === 'loading');

  protected readonly loadMoreError = computed(() => {
    const state = this.loadMoreState();
    return state.status === 'error' ? state.message : '';
  });

  protected readonly countLabel = computed(() => {
    const count = this.events().length;
    return count === 1 ? '1 exibido' : `${count} exibidos`;
  });

  protected readonly rows = computed(() =>
    this.events().map((e) => ({
      id: e.event_id,
      when: formatDateTime(e.timestamp),
      tool: toolLabel(e.tool),
      badgeClass: `tool-${e.tool}`,
      quantity: formatNumber(e.quantity),
      cost: formatUsd(e.cost_usd),
    })),
  );
}
