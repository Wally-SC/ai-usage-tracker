import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { UsageDashboard } from './usage-dashboard';
import { MonthlySummary, UsageEvent } from './usage.models';

const summary: MonthlySummary = {
  developer_id: 'alice',
  month: '2026-12',
  total_cost_usd: 1.5,
  total_events: 2,
  by_tool: {
    devin: { events: 0, quantity: 0, cost_usd: 0 },
    copilot: { events: 2, quantity: 15, cost_usd: 1.5 },
    bedrock: { events: 0, quantity: 0, cost_usd: 0 },
  },
  last_activity: '2026-12-10T09:00:00Z',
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

const secondPageEvent: UsageEvent = {
  event_id: '22222222-2222-4222-8222-222222222222',
  developer_id: 'alice',
  tool: 'devin',
  quantity: 1,
  cost_usd: 2.25,
  timestamp: '2026-12-09T09:00:00Z',
};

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

  const summaryUrl = (dev: string, month = '2026-12') => `http://localhost:8080/developers/${dev}/summary?month=${month}`;
  const eventsUrl = (dev: string, nextToken?: string) =>
    nextToken
      ? `http://localhost:8080/developers/${dev}/events?limit=5&next_token=${nextToken}`
      : `http://localhost:8080/developers/${dev}/events?limit=5`;

  it('começa no estado inicial com a busca desabilitada', () => {
    expect(el.textContent).toContain('Informe um developer');
    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
  });

  it('mostra carregando enquanto as requisições estão pendentes', async () => {
    await searchFor('alice');

    expect(el.querySelector('[role="status"]')?.textContent).toContain('Carregando');

    http.expectOne(summaryUrl('alice')).flush(summary);
    http.expectOne(eventsUrl('alice')).flush({ items: events });
  });

  it('renderiza cards, tabela por ferramenta e eventos no sucesso', async () => {
    await searchFor('alice');
    http.expectOne(summaryUrl('alice')).flush(summary);
    http.expectOne(eventsUrl('alice')).flush({ items: events });
    await fixture.whenStable();

    const cards = el.querySelectorAll('app-summary-cards .card');
    expect(cards).toHaveLength(3);
    expect(cards[0].textContent).toContain('US$');
    expect(el.querySelector('app-tool-table')!.textContent).toContain('Copilot');
    expect(el.querySelector('app-tool-table')!.textContent).toContain('100%');
    // Quantidade sempre com a unidade da ferramenta, e sem card de quantidade total.
    expect(el.querySelector('app-tool-table')!.textContent).toContain('15 requisições');
    expect(el.querySelector('app-recent-events')!.textContent).toContain('10 requisições');
    expect(el.querySelector('app-summary-cards')!.textContent).toContain('Última atividade');
    expect(el.querySelector('app-summary-cards')!.textContent).not.toContain('Quantidade');
    expect(el.querySelectorAll('app-recent-events tbody tr')).toHaveLength(1);
    expect(el.querySelector('app-recent-events caption')!.textContent).toContain('todos os meses');
    expect(el.querySelector('button.load-more')).toBeNull();
  });

  it('permite selecionar atalho de developer e buscar direto', async () => {
    const monthInput = el.querySelector<HTMLInputElement>('input[name="month"]')!;
    monthInput.value = '2026-12';
    monthInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    const devChip = Array.from(el.querySelectorAll<HTMLButtonElement>('.chip')).find(
      (btn) => btn.textContent?.trim() === 'dev-123',
    )!;
    devChip.click();
    await fixture.whenStable();

    http.expectOne(summaryUrl('dev-123')).flush({ ...summary, developer_id: 'dev-123' });
    http.expectOne(eventsUrl('dev-123')).flush({ items: events });
    await fixture.whenStable();

    expect(devChip.classList.contains('active')).toBe(true);
    expect(el.querySelector('app-summary-cards')!.textContent).toContain('dev-123');
  });

  it('pagina eventos recentes usando next_token e trata erro ao carregar mais', async () => {
    await searchFor('alice');
    http.expectOne(summaryUrl('alice')).flush(summary);
    http.expectOne(eventsUrl('alice')).flush({ items: events, next_token: 'cursor-1' });
    await fixture.whenStable();

    const loadMoreBtn = el.querySelector<HTMLButtonElement>('button.load-more')!;
    expect(loadMoreBtn).not.toBeNull();

    loadMoreBtn.click();
    await fixture.whenStable();
    expect(loadMoreBtn.disabled).toBe(true);

    http
      .expectOne(eventsUrl('alice', 'cursor-1'))
      .flush({ errors: [{ message: 'falha temporária' }] }, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();

    expect(el.querySelector('app-recent-events [role="alert"]')?.textContent).toContain('falha temporária');

    el.querySelector<HTMLButtonElement>('button.load-more')!.click();
    await fixture.whenStable();
    http.expectOne(eventsUrl('alice', 'cursor-1')).flush({ items: [secondPageEvent] });
    await fixture.whenStable();

    expect(el.querySelectorAll('app-recent-events tbody tr')).toHaveLength(2);
    expect(el.querySelector('button.load-more')).toBeNull();
  });

  it('abre o formulário de registro e atualiza o dashboard após criar evento', async () => {
    el.querySelector<HTMLButtonElement>('button.toggle-composer')!.click();
    await fixture.whenStable();

    const composer = el.querySelector('app-event-composer');
    expect(composer).not.toBeNull();

    const devInput = composer!.querySelector<HTMLInputElement>('input[name="new-developer"]')!;
    devInput.value = 'alice';
    devInput.dispatchEvent(new Event('input'));
    const tsInput = composer!.querySelector<HTMLInputElement>('input[name="new-timestamp"]')!;
    tsInput.value = '2026-12-12T10:00';
    tsInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    composer!.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    const postReq = http.expectOne('http://localhost:8080/events');
    expect(postReq.request.method).toBe('POST');
    postReq.flush(
      {
        event_id: postReq.request.body.event_id,
        developer_id: 'alice',
        tool: 'copilot',
        quantity: 10,
        cost_usd: 0.1,
        timestamp: '2026-12-12T13:00:00Z',
      },
      { status: 201, statusText: 'Created' },
    );
    await fixture.whenStable();

    http.expectOne(summaryUrl('alice', '2026-12')).flush(summary);
    http.expectOne(eventsUrl('alice')).flush({ items: events });
    await fixture.whenStable();

    expect(el.querySelector('app-summary-cards')).not.toBeNull();
  });

  it('trata 404 como estado vazio, não como erro', async () => {
    await searchFor('ninguem');
    http.expectOne(summaryUrl('ninguem')).flush(null, { status: 404, statusText: 'Not Found' });
    http.expectOne(eventsUrl('ninguem'));
    await fixture.whenStable();

    expect(el.textContent).toContain('Nenhum evento encontrado para ninguem');
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('mostra as mensagens da API no estado de erro e permite tentar novamente no 503', async () => {
    await searchFor('alice');
    http
      .expectOne(summaryUrl('alice'))
      .flush({ errors: [{ field: 'month', message: 'formato inválido' }] }, { status: 400, statusText: 'Bad Request' });
    http.expectOne(eventsUrl('alice'));
    await fixture.whenStable();

    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('month: formato inválido');

    await searchFor('alice');
    http.expectOne(summaryUrl('alice')).flush({ status: 'unavailable' }, { status: 503, statusText: 'Service Unavailable' });
    http.expectOne(eventsUrl('alice'));
    await fixture.whenStable();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('503');
    el.querySelector<HTMLButtonElement>('button.retry-btn')!.click();
    await fixture.whenStable();

    http.expectOne(summaryUrl('alice')).flush(summary);
    http.expectOne(eventsUrl('alice')).flush({ items: events });
    await fixture.whenStable();

    expect(el.querySelector('app-recent-events')!.textContent).toContain('11111111');
  });

  it('mostra mensagem de mês sem uso quando o developer existe mas não usou no mês', async () => {
    await searchFor('alice');
    http.expectOne(summaryUrl('alice')).flush({
      ...summary,
      total_cost_usd: 0,
      total_events: 0,
      by_tool: {
        devin: { events: 0, quantity: 0, cost_usd: 0 },
        copilot: { events: 0, quantity: 0, cost_usd: 0 },
        bedrock: { events: 0, quantity: 0, cost_usd: 0 },
      },
      last_activity: null,
    });
    http.expectOne(eventsUrl('alice')).flush({ items: events });
    await fixture.whenStable();

    expect(el.querySelector('app-tool-table')!.textContent).toContain('Nenhum uso registrado neste mês');
    expect(el.querySelector('app-summary-cards')!.textContent).toContain('Sem atividade no mês');
  });
});
