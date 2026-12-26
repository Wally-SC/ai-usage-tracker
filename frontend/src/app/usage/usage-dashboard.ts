import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { forkJoin, Subscription } from 'rxjs';

import { DashboardState, extractErrorMessages, stateFromError } from './dashboard-state';
import { EventComposer } from './event-composer';
import { currentMonth } from './format';
import { RecentEvents } from './recent-events';
import { SummaryCards } from './summary-cards';
import { ToolTable } from './tool-table';
import { UsageApi } from './usage-api';
import { UsageEvent } from './usage.models';

// 5 por página: com o seed (até 8 eventos por developer) o "Carregar mais
// eventos" aparece já na primeira busca, então a paginação por next_token é
// demonstrável pela tela, e não só pelo curl.
const RECENT_EVENTS_LIMIT = 5;
// Os sete do seed, cada um com um perfil diferente (ano inteiro, só os
// últimos meses, só o mês corrente, nenhum no mês corrente...), para a tela
// ser exercitada em mais de um formato sem precisar digitar id.
const QUICK_DEVELOPERS = [
  'dev-123',
  'dev-234',
  'dev-456',
  'dev-567',
  'dev-789',
  'dev-890',
  'dev-901',
] as const;

@Component({
  selector: 'app-usage-dashboard',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SummaryCards, ToolTable, RecentEvents, EventComposer],
  templateUrl: './usage-dashboard.html',
  styleUrl: './usage-dashboard.css',
})
export class UsageDashboard {
  private readonly api = inject(UsageApi);
  private request?: Subscription;
  private loadMoreRequest?: Subscription;
  private lastQuery?: { developerId: string; month: string };

  protected readonly quickDevelopers = QUICK_DEVELOPERS;
  protected readonly developerId = signal('');
  protected readonly month = signal(currentMonth(new Date()));
  protected readonly state = signal<DashboardState>({ status: 'idle' });
  protected readonly showComposer = signal(false);

  protected readonly canSearch = computed(
    () => this.developerId().trim() !== '' && this.month() !== '' && this.state().status !== 'loading',
  );

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.request?.unsubscribe();
      this.loadMoreRequest?.unsubscribe();
    });
  }

  protected search(event: Event): void {
    event.preventDefault();
    if (!this.canSearch()) {
      return;
    }
    this.loadDashboard(this.developerId().trim(), this.month());
  }

  protected selectDeveloper(dev: string): void {
    this.developerId.set(dev);
    if (this.month() !== '') {
      this.loadDashboard(dev, this.month());
    }
  }

  protected retry(): void {
    if (this.lastQuery) {
      this.loadDashboard(this.lastQuery.developerId, this.lastQuery.month);
      return;
    }
    const dev = this.developerId().trim();
    const month = this.month();
    if (dev && month) {
      this.loadDashboard(dev, month);
    }
  }

  protected toggleComposer(): void {
    this.showComposer.update((open) => !open);
  }

  protected onEventCreated(event: UsageEvent): void {
    const eventMonth = event.timestamp.slice(0, 7);
    this.developerId.set(event.developer_id);
    if (eventMonth) {
      this.month.set(eventMonth);
    }
    this.loadDashboard(event.developer_id, eventMonth || this.month());
  }

  protected loadMoreEvents(): void {
    const current = this.state();
    if (
      current.status !== 'success' ||
      !current.nextToken ||
      current.loadMore.status === 'loading'
    ) {
      return;
    }

    this.loadMoreRequest?.unsubscribe();
    this.state.set({ ...current, loadMore: { status: 'loading' } });

    this.loadMoreRequest = this.api
      .getRecentEvents(current.summary.developer_id, RECENT_EVENTS_LIMIT, current.nextToken)
      .subscribe({
        next: (page) => {
          const latest = this.state();
          if (latest.status !== 'success') {
            return;
          }
          const seen = new Set(latest.events.map((e) => e.event_id));
          const appended = page.items.filter((e) => !seen.has(e.event_id));
          this.state.set({
            ...latest,
            events: [...latest.events, ...appended],
            nextToken: page.next_token,
            loadMore: { status: 'idle' },
          });
        },
        error: (error: unknown) => {
          const latest = this.state();
          if (latest.status !== 'success') {
            return;
          }
          const [message] = extractErrorMessages(error);
          this.state.set({
            ...latest,
            loadMore: { status: 'error', message },
          });
        },
      });
  }

  protected onDeveloperInput(event: Event): void {
    this.developerId.set((event.target as HTMLInputElement).value);
  }

  protected onMonthInput(event: Event): void {
    this.month.set((event.target as HTMLInputElement).value);
  }

  private loadDashboard(developerId: string, month: string): void {
    this.lastQuery = { developerId, month };
    // Cancela buscas anteriores ainda em andamento para uma resposta antiga
    // não sobrescrever a nova.
    this.request?.unsubscribe();
    this.loadMoreRequest?.unsubscribe();
    this.state.set({ status: 'loading' });

    this.request = forkJoin({
      summary: this.api.getSummary(developerId, month),
      page: this.api.getRecentEvents(developerId, RECENT_EVENTS_LIMIT),
    }).subscribe({
      next: ({ summary, page }) =>
        this.state.set({
          status: 'success',
          summary,
          events: page.items,
          nextToken: page.next_token,
          loadMore: { status: 'idle' },
        }),
      error: (error: unknown) => this.state.set(stateFromError(error, developerId)),
    });
  }
}
