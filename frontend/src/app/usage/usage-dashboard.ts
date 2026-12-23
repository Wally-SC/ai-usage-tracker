import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { forkJoin, Subscription } from 'rxjs';

import { DashboardState, stateFromError } from './dashboard-state';
import { currentMonth } from './format';
import { RecentEvents } from './recent-events';
import { SummaryCards } from './summary-cards';
import { ToolTable } from './tool-table';
import { UsageApi } from './usage-api';

const RECENT_EVENTS_LIMIT = 10;

@Component({
  selector: 'app-usage-dashboard',
  imports: [SummaryCards, ToolTable, RecentEvents],
  templateUrl: './usage-dashboard.html',
  styleUrl: './usage-dashboard.css',
})
export class UsageDashboard {
  private readonly api = inject(UsageApi);
  private request?: Subscription;

  protected readonly developerId = signal('');
  protected readonly month = signal(currentMonth(new Date()));
  protected readonly state = signal<DashboardState>({ status: 'idle' });

  protected readonly canSearch = computed(
    () => this.developerId().trim() !== '' && this.month() !== '' && this.state().status !== 'loading',
  );

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
  }

  protected search(event: Event): void {
    event.preventDefault();
    if (!this.canSearch()) {
      return;
    }
    const developerId = this.developerId().trim();
    const month = this.month();

    // Cancela uma busca anterior ainda em andamento para uma resposta antiga
    // não sobrescrever a nova.
    this.request?.unsubscribe();
    this.state.set({ status: 'loading' });

    this.request = forkJoin({
      summary: this.api.getSummary(developerId, month),
      page: this.api.getRecentEvents(developerId, RECENT_EVENTS_LIMIT),
    }).subscribe({
      next: ({ summary, page }) => this.state.set({ status: 'success', summary, events: page.events }),
      error: (error: unknown) => this.state.set(stateFromError(error, developerId)),
    });
  }

  protected onDeveloperInput(event: Event): void {
    this.developerId.set((event.target as HTMLInputElement).value);
  }

  protected onMonthInput(event: Event): void {
    this.month.set((event.target as HTMLInputElement).value);
  }
}
