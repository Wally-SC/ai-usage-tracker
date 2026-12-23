import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { LoadMoreState } from './dashboard-state';
import { formatDateTime, formatQuantity, formatUsd, toolLabel } from './format';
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
              <th scope="col">ID</th>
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
                <td>
                  <code class="event-id" [title]="row.id">{{ row.shortId }}</code>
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
    .hint {
      font-weight: 400;
      font-size: 0.875rem;
      color: var(--text-muted);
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
    tbody tr:last-child td {
      border-bottom: 0;
    }
    thead th {
      font-size: 0.76rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
      font-weight: 600;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .event-id {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.78rem;
      color: var(--text-muted);
      background: var(--itau-blue-soft);
      padding: 0.15rem 0.45rem;
      border-radius: 5px;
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
    .load-error {
      margin: 0.85rem 0 0;
      padding: 0.7rem 0.95rem;
      background: #fff5f5;
      border: 1px solid #feb2b2;
      border-radius: 10px;
      color: #822727;
      font-size: 0.875rem;
    }
    .actions {
      margin-top: 1.05rem;
      display: flex;
      justify-content: center;
    }
    .load-more {
      padding: 0.55rem 1.25rem;
      border: 1px solid var(--itau-blue-border);
      border-radius: 10px;
      background: var(--itau-blue-soft);
      color: var(--itau-blue);
      font: inherit;
      font-size: 0.875rem;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
    }
    .load-more:hover:not(:disabled) {
      background: var(--itau-orange-soft);
      border-color: var(--itau-orange);
      color: var(--itau-orange-text);
    }
    .load-more:disabled {
      opacity: 0.65;
      cursor: wait;
    }
    .load-more:focus-visible {
      outline: 3px solid var(--focus-ring);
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
      shortId: e.event_id.slice(0, 8),
      when: formatDateTime(e.timestamp),
      tool: toolLabel(e.tool),
      badgeClass: `tool-${e.tool}`,
      quantity: formatQuantity(e.quantity, e.tool),
      cost: formatUsd(e.cost_usd),
    })),
  );
}
