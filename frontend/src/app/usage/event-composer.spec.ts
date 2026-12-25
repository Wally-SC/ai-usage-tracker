import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { EventComposer } from './event-composer';
import { UsageEvent } from './usage.models';

describe('EventComposer', () => {
  let fixture: ComponentFixture<EventComposer>;
  let http: HttpTestingController;
  let el: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClientTesting()] });
    fixture = TestBed.createComponent(EventComposer);
    http = TestBed.inject(HttpTestingController);
    el = fixture.nativeElement;
    fixture.componentRef.setInput('defaultDeveloper', 'bruno');
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  it('pré-preenche o developer e desabilita o envio quando vazio', async () => {
    const devInput = el.querySelector<HTMLInputElement>('input[name="new-developer"]')!;
    expect(devInput.value).toBe('bruno');

    devInput.value = '   ';
    devInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
  });

  it('envia exatamente a ferramenta que está selecionada na tela', async () => {
    const select = el.querySelector<HTMLSelectElement>('select[name="new-tool"]')!;
    const exibida = select.options[select.selectedIndex].value;

    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    const req = http.expectOne('http://localhost:8080/events');
    // Antes da correção a tela mostrava "Devin" e o corpo ia com "copilot".
    expect(req.request.body.tool).toBe(exibida);
    req.flush(
      { ...req.request.body, timestamp: '2026-12-10T12:00:00Z' },
      { status: 201, statusText: 'Created' },
    );
    await fixture.whenStable();
  });

  it('mostra erro da API quando POST /events falha com 400', async () => {
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    const req = http.expectOne('http://localhost:8080/events');
    req.flush(
      {
        errors: [
          { field: 'quantity', message: 'deve ser maior que 0' },
          { field: 'timestamp', message: 'não pode estar no futuro' },
        ],
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await fixture.whenStable();

    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('quantity: deve ser maior que 0');
    expect(alert?.textContent).toContain('timestamp: não pode estar no futuro');
  });

  it('emite evento criado e mostra confirmação no sucesso', async () => {
    const emitted: UsageEvent[] = [];
    fixture.componentInstance.created.subscribe((ev) => emitted.push(ev));

    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    const req = http.expectOne('http://localhost:8080/events');
    const created: UsageEvent = {
      event_id: req.request.body.event_id,
      developer_id: 'bruno',
      tool: 'copilot',
      quantity: 10,
      cost_usd: 0.1,
      timestamp: '2026-12-10T12:00:00Z',
    };
    req.flush(created, { status: 201, statusText: 'Created' });
    await fixture.whenStable();

    expect(emitted).toEqual([created]);
    expect(el.querySelector('[role="status"]')?.textContent).toContain('bruno');
  });
});
