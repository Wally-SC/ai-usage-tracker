import { HttpErrorResponse } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { UsageApi } from './usage-api';
import { CreateEventRequest, MonthlySummary, UsageEvent } from './usage.models';

describe('UsageApi', () => {
  let api: UsageApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClientTesting()] });
    api = TestBed.inject(UsageApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('busca o resumo do mês com o developer codificado na URL', async () => {
    const summary: MonthlySummary = {
      developer_id: 'ana maria',
      month: '2026-12',
      total_cost_usd: 0.5,
      total_events: 1,
      by_tool: {
        devin: { events: 0, quantity: 0, cost_usd: 0 },
        copilot: { events: 1, quantity: 10, cost_usd: 0.5 },
        bedrock: { events: 0, quantity: 0, cost_usd: 0 },
      },
      last_activity: '2026-12-10T09:00:00Z',
    };

    const result = firstValueFrom(api.getSummary('ana maria', '2026-12'));
    const req = http.expectOne('http://localhost:8080/developers/ana%20maria/summary?month=2026-12');
    expect(req.request.method).toBe('GET');
    req.flush(summary);

    expect(await result).toEqual(summary);
  });

  it('busca eventos recentes com limit e next_token quando informado', async () => {
    const first = firstValueFrom(api.getRecentEvents('alice', 10));
    http.expectOne('http://localhost:8080/developers/alice/events?limit=10').flush({ items: [], next_token: 'tok1' });
    expect(await first).toEqual({ items: [], next_token: 'tok1' });

    const second = firstValueFrom(api.getRecentEvents('alice', 10, 'tok1'));
    http.expectOne('http://localhost:8080/developers/alice/events?limit=10&next_token=tok1').flush({ items: [] });
    expect(await second).toEqual({ items: [] });
  });

  it('envia POST /events para registrar novo evento', async () => {
    const payload: CreateEventRequest = {
      event_id: '11111111-1111-4111-8111-111111111111',
      developer_id: 'alice',
      tool: 'copilot',
      quantity: 15,
      cost_usd: 0.25,
      timestamp: '2026-12-10T09:00:00Z',
    };
    const created: UsageEvent = { ...payload };

    const result = firstValueFrom(api.createEvent(payload));
    const req = http.expectOne('http://localhost:8080/events');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(payload);
    req.flush(created, { status: 201, statusText: 'Created' });

    expect(await result).toEqual(created);
  });

  it('propaga o 404 como HttpErrorResponse para o componente decidir o estado', async () => {
    const result = firstValueFrom(api.getSummary('ninguem', '2026-12'));
    http
      .expectOne('http://localhost:8080/developers/ninguem/summary?month=2026-12')
      .flush({ errors: [{ message: 'nenhum evento' }] }, { status: 404, statusText: 'Not Found' });

    await expect(result).rejects.toBeInstanceOf(HttpErrorResponse);
  });
});
