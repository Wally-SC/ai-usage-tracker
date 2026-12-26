import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { forkJoin, Subscription } from 'rxjs';

import { AdminState, DashboardState, extractErrorMessages, stateFromError } from './dashboard-state';
import { EventComposer } from './event-composer';
import { currentMonth } from './format';
import { RecentEvents } from './recent-events';
import { SquadOverview } from './squad-overview';
import { SummaryCards } from './summary-cards';
import { ToolTable } from './tool-table';
import { UsageApi } from './usage-api';
import { UsageEvent } from './usage.models';
import { overviewCsvFilename, overviewToCsv } from './csv';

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

// Quantos developers o painel do admin pede por página. Acima disso aparece
// "Carregar mais developers": é o mesmo next_token da listagem de eventos, e é
// o que faz a tela continuar funcionando com mais gente do que cabe na tela.
const OVERVIEW_PAGE_SIZE = 10;

/**
 * Perfil de quem está olhando.
 *
 * Aqui é um seletor, de propósito: autenticação não faz parte do case, e um
 * login falso daria a impressão de uma garantia que não existe. Em produção
 * quem decide isto é o token no gateway, não a tela — está escrito em
 * docs/PAINEL-ADMIN.md, junto com onde a checagem entraria.
 */
export type Role = 'admin' | 'developer';

@Component({
  selector: 'app-usage-dashboard',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SummaryCards, ToolTable, RecentEvents, EventComposer, SquadOverview],
  templateUrl: './usage-dashboard.html',
  styleUrl: './usage-dashboard.css',
})
export class UsageDashboard {
  private readonly api = inject(UsageApi);
  private request?: Subscription;
  private loadMoreRequest?: Subscription;
  private lastQuery?: { developerId: string; month: string };
  private overviewRequest?: Subscription;
  private overviewMoreRequest?: Subscription;

  protected readonly quickDevelopers = QUICK_DEVELOPERS;
  protected readonly developerId = signal('');
  protected readonly month = signal(currentMonth(new Date()));
  protected readonly state = signal<DashboardState>({ status: 'idle' });
  protected readonly showComposer = signal(false);
  protected readonly role = signal<Role>('developer');
  protected readonly adminState = signal<AdminState>({ status: 'idle' });

  protected readonly canSearch = computed(
    () => this.developerId().trim() !== '' && this.month() !== '' && this.state().status !== 'loading',
  );

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.request?.unsubscribe();
      this.loadMoreRequest?.unsubscribe();
      this.overviewRequest?.unsubscribe();
      this.overviewMoreRequest?.unsubscribe();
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

  protected selectRole(role: Role): void {
    if (this.role() === role) {
      return;
    }
    this.role.set(role);
    if (role === 'admin') {
      this.loadOverview(this.month());
    }
  }

  /** Clique num developer do painel: desce para a visão individual dele. */
  protected inspectDeveloper(dev: string): void {
    this.role.set('developer');
    this.selectDeveloper(dev);
  }

  protected retryOverview(): void {
    this.loadOverview(this.month());
  }

  protected loadMoreDevelopers(): void {
    const current = this.adminState();
    if (
      current.status !== 'success' ||
      !current.overview.next_token ||
      current.loadMore.status === 'loading'
    ) {
      return;
    }

    this.overviewMoreRequest?.unsubscribe();
    this.adminState.set({ ...current, loadMore: { status: 'loading' } });

    this.overviewMoreRequest = this.api
      .getOverview(current.overview.month, OVERVIEW_PAGE_SIZE, current.overview.next_token)
      .subscribe({
        next: (page) => {
          const latest = this.adminState();
          if (latest.status !== 'success') {
            return;
          }
          const seen = new Set(latest.overview.developers.map((d) => d.developer_id));
          const appended = page.developers.filter((d) => !seen.has(d.developer_id));
          this.adminState.set({
            ...latest,
            overview: {
              ...latest.overview,
              // Os totais vêm da própria página; somar as duas dá o total das
              // páginas já carregadas, que é o que a tela está mostrando.
              total_cost_usd: latest.overview.total_cost_usd + page.total_cost_usd,
              total_events: latest.overview.total_events + page.total_events,
              developers: [...latest.overview.developers, ...appended],
              next_token: page.next_token,
            },
            loadMore: { status: 'idle' },
          });
        },
        error: (error: unknown) => {
          const latest = this.adminState();
          if (latest.status !== 'success') {
            return;
          }
          const [message] = extractErrorMessages(error);
          this.adminState.set({ ...latest, loadMore: { status: 'error', message } });
        },
      });
  }

  /**
   * Exporta o que está na tela, no navegador mesmo: o dado já veio da API, e
   * gerar o arquivo aqui não custa mais uma rota nem mais uma consulta. Quando
   * o export precisar do mês inteiro de todo mundo, e não só da página
   * carregada, ele vira ?format=csv na própria API — está em
   * docs/PAINEL-ADMIN.md.
   */
  protected exportOverviewCsv(): void {
    const current = this.adminState();
    if (current.status !== 'success') {
      return;
    }

    const blob = new Blob([overviewToCsv(current.overview)], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = overviewCsvFilename(current.overview.month);
    link.click();
    URL.revokeObjectURL(url);
  }

  protected onDeveloperInput(event: Event): void {
    this.developerId.set((event.target as HTMLInputElement).value);
  }

  protected onMonthInput(event: Event): void {
    const month = (event.target as HTMLInputElement).value;
    this.month.set(month);
    if (this.role() === 'admin' && month !== '') {
      this.loadOverview(month);
    }
  }

  private loadOverview(month: string): void {
    this.overviewRequest?.unsubscribe();
    this.overviewMoreRequest?.unsubscribe();
    this.adminState.set({ status: 'loading' });

    this.overviewRequest = this.api.getOverview(month, OVERVIEW_PAGE_SIZE).subscribe({
      next: (overview) =>
        this.adminState.set({ status: 'success', overview, loadMore: { status: 'idle' } }),
      error: (error: unknown) =>
        this.adminState.set({ status: 'error', messages: extractErrorMessages(error) }),
    });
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
