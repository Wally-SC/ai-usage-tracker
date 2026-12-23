import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { UsageDashboard } from './usage-dashboard';
import { MonthlySummary, UsageEvent } from './usage.models';

const summary: MonthlySummary = {
  developer_id: 'alice',
  month: '2026-12',
  total_events: 2,
  total_quantity: 15,
  total_cost_usd: 1.5,
  by_tool: [
    { tool: 'devin', events: 0, quantity: 0, cost_usd: 0 },
    { tool: 'copilot', events: 2, quantity: 15, cost_usd: 1.5 },
    { tool: 'bedrock', events: 0, quantity: 0, cost_usd: 0 },
  ],
};

const events: UsageEvent[] = [
  {
    event_id: '11111111-1111-4111-8111-111111111111',
    developer_id: 'alice',
    tool: 'copilot',
    quantity: 10,
    cost_usd: 1,
    timestamp: '2026-12-10T09:00:00Z',
  },
];

describe('UsageDashboard', () => {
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

  afterEach(() => http.verify());

  async function searchFor(developer: string, month = '2026-12'): Promise<void> {
    const devInput = el.querySelector<HTMLInputElement>('input[name="developer"]')!;
    const monthInput = el.querySelector<HTMLInputElement>('input[name="month"]')!;
    devInput.value = developer;
    devInput.dispatchEvent(new Event('input'));
    monthInput.value = month;
    monthInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  }

  const summaryUrl = (dev: string) => `/api/developers/${dev}/summary?month=2026-12`;
  const eventsUrl = (dev: string) => `/api/developers/${dev}/events?limit=10`;

  it('começa no estado inicial com a busca desabilitada', () => {
    expect(el.textContent).toContain('Informe um developer');
    expect(el.querySelector('button')!.disabled).toBe(true);
  });

  it('mostra carregando enquanto as requisições estão pendentes', async () => {
    await searchFor('alice');

    expect(el.querySelector('[role="status"]')?.textContent).toContain('Carregando');

    http.expectOne(summaryUrl('alice')).flush(summary);
    http.expectOne(eventsUrl('alice')).flush({ events });
  });

  it('renderiza cards, tabela por ferramenta e eventos no sucesso', async () => {
    await searchFor('alice');
    http.expectOne(summaryUrl('alice')).flush(summary);
    http.expectOne(eventsUrl('alice')).flush({ events });
    await fixture.whenStable();

    const cards = el.querySelectorAll('app-summary-cards li');
    expect(cards).toHaveLength(3);
    expect(cards[0].textContent).toContain('US$');
    expect(el.querySelector('app-tool-table')!.textContent).toContain('Copilot');
    expect(el.querySelectorAll('app-recent-events tbody tr')).toHaveLength(1);
    expect(el.querySelector('app-recent-events caption')!.textContent).toContain('todos os meses');
  });

  it('trata 404 como estado vazio, não como erro', async () => {
    await searchFor('ninguem');
    http.expectOne(summaryUrl('ninguem')).flush(null, { status: 404, statusText: 'Not Found' });
    http.expectOne(eventsUrl('ninguem'));
    await fixture.whenStable();

    expect(el.textContent).toContain('Nenhum evento encontrado para ninguem');
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('mostra as mensagens da API no estado de erro', async () => {
    await searchFor('alice');
    http
      .expectOne(summaryUrl('alice'))
      .flush({ errors: [{ field: 'month', message: 'formato inválido' }] }, { status: 400, statusText: 'Bad Request' });
    http.expectOne(eventsUrl('alice'));
    await fixture.whenStable();

    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('month: formato inválido');
  });

  it('mostra mensagem de mês sem uso quando o developer existe mas não usou no mês', async () => {
    await searchFor('alice');
    http.expectOne(summaryUrl('alice')).flush({
      ...summary,
      total_events: 0,
      total_quantity: 0,
      total_cost_usd: 0,
      by_tool: summary.by_tool.map((t) => ({ ...t, events: 0, quantity: 0, cost_usd: 0 })),
    });
    http.expectOne(eventsUrl('alice')).flush({ events });
    await fixture.whenStable();

    expect(el.querySelector('app-tool-table')!.textContent).toContain('Nenhum uso registrado neste mês');
  });
});
