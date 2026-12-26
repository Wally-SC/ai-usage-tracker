import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { UsageDashboard } from './usage-dashboard';
import { MonthlySummary, SquadOverview } from './usage.models';

const developer = (id: string, cost: number, events: number): MonthlySummary => ({
  developer_id: id,
  month: '2026-12',
  total_cost_usd: cost,
  total_events: events,
  by_tool: {
    devin: { events, quantity: events, cost_usd: cost },
    copilot: { events: 0, quantity: 0, cost_usd: 0 },
    bedrock: { events: 0, quantity: 0, cost_usd: 0 },
  },
  last_activity: events > 0 ? '2026-12-10T09:00:00Z' : null,
});

const overview: SquadOverview = {
  month: '2026-12',
  total_cost_usd: 7.5,
  total_events: 6,
  developers: [developer('dev-789', 5, 4), developer('dev-123', 2.5, 2), developer('dev-901', 0, 0)],
};

const overviewUrl = (month = '2026-12', nextToken?: string) =>
  nextToken
    ? `http://localhost:8080/overview?month=${month}&limit=10&next_token=${nextToken}`
    : `http://localhost:8080/overview?month=${month}&limit=10`;

describe('UsageDashboard no perfil admin', () => {
  let fixture: ComponentFixture<UsageDashboard>;
  let http: HttpTestingController;
  let el: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClientTesting()] });
    fixture = TestBed.createComponent(UsageDashboard);
    http = TestBed.inject(HttpTestingController);
    el = fixture.nativeElement;
    await fixture.whenStable();
  });

  const roleButton = (label: string): HTMLButtonElement =>
    [...el.querySelectorAll<HTMLButtonElement>('.role-switch button')].find(
      (b) => b.textContent?.trim() === label,
    )!;

  async function enterAdmin(): Promise<void> {
    roleButton('Admin').click();
    await fixture.whenStable();
  }

  it('começa no perfil developer, sem chamar o painel da squad', () => {
    expect(roleButton('Developer').getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('app-squad-overview')).toBeNull();
    http.verify();
  });

  it('ao entrar no admin busca o mês corrente e lista todo mundo', async () => {
    await enterAdmin();

    expect(el.querySelector('[role="status"]')?.textContent).toContain('Carregando');
    http.expectOne(overviewUrl()).flush(overview);
    await fixture.whenStable();

    const panel = el.querySelector('app-squad-overview')!;
    expect(panel.textContent).toContain('Consumo da squad');
    expect(panel.textContent).toContain('3 developers');
    // Uma linha por developer, na ordem que a API mandou (custo decrescente).
    const rows = [...panel.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.querySelector('.dev-link')!.textContent!.trim())).toEqual([
      'dev-789',
      'dev-123',
      'dev-901',
    ]);
    // Quem não consumiu no mês aparece, marcado, em vez de sumir da lista.
    expect(rows[2].classList.contains('inactive')).toBe(true);
    http.verify();
  });

  it('não mostra a busca por developer enquanto está no admin', async () => {
    await enterAdmin();
    http.expectOne(overviewUrl()).flush(overview);
    await fixture.whenStable();

    expect(el.querySelector('input[name="developer"]')).toBeNull();
    expect(el.querySelector('input[name="month"]')).not.toBeNull();
    http.verify();
  });

  it('trocar o mês rebusca o painel', async () => {
    await enterAdmin();
    http.expectOne(overviewUrl()).flush(overview);
    await fixture.whenStable();

    const monthInput = el.querySelector<HTMLInputElement>('input[name="month"]')!;
    monthInput.value = '2026-03';
    monthInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    http.expectOne(overviewUrl('2026-03')).flush({ ...overview, month: '2026-03' });
    await fixture.whenStable();

    expect(el.querySelector('app-squad-overview')!.textContent).toContain('Março de 2026');
    http.verify();
  });

  it('clicar num developer desce para a visão individual dele', async () => {
    await enterAdmin();
    http.expectOne(overviewUrl()).flush(overview);
    await fixture.whenStable();

    el.querySelector<HTMLButtonElement>('.dev-link')!.click();
    await fixture.whenStable();

    expect(roleButton('Developer').getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('app-squad-overview')).toBeNull();
    http.expectOne('http://localhost:8080/developers/dev-789/summary?month=2026-12').flush(
      developer('dev-789', 5, 4),
    );
    http.expectOne('http://localhost:8080/developers/dev-789/events?limit=5').flush({ items: [] });
    await fixture.whenStable();

    expect(el.querySelector('app-summary-cards')!.textContent).toContain('dev-789');
    http.verify();
  });

  it('pagina developers e soma os totais das páginas carregadas', async () => {
    await enterAdmin();
    http.expectOne(overviewUrl()).flush({ ...overview, next_token: 'ZGV2LTkwMQ' });
    await fixture.whenStable();

    el.querySelector<HTMLButtonElement>('app-squad-overview .load-more')!.click();
    await fixture.whenStable();

    http.expectOne(overviewUrl('2026-12', 'ZGV2LTkwMQ')).flush({
      month: '2026-12',
      total_cost_usd: 1.5,
      total_events: 1,
      developers: [developer('dev-999', 1.5, 1)],
    });
    await fixture.whenStable();

    const panel = el.querySelector('app-squad-overview')!;
    expect(panel.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(panel.textContent).toContain('4 developers');
    expect(panel.querySelector('.hero-value')!.textContent).toContain('9,00');
    expect(panel.querySelector('.load-more')).toBeNull();
    http.verify();
  });

  it('mostra erro com botão de repetir quando a API falha', async () => {
    await enterAdmin();
    http.expectOne(overviewUrl()).flush({ errors: [{ message: 'erro interno' }] }, { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    expect(el.querySelector('[role="alert"]')!.textContent).toContain('Não foi possível carregar o painel');

    el.querySelector<HTMLButtonElement>('.retry-btn')!.click();
    await fixture.whenStable();
    http.expectOne(overviewUrl()).flush(overview);
    await fixture.whenStable();

    expect(el.querySelector('app-squad-overview')).not.toBeNull();
    http.verify();
  });
});
