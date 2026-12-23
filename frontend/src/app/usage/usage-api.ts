import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { Observable } from 'rxjs';

import { EventPage, MonthlySummary } from './usage.models';

// Caminho relativo: no Docker o nginx encaminha /api para a API, e no
// `ng serve` o proxy.conf.json faz o mesmo. Por isso não precisa de CORS.
const API_BASE = '/api';

@Service()
export class UsageApi {
  private readonly http = inject(HttpClient);

  getSummary(developerId: string, month: string): Observable<MonthlySummary> {
    return this.http.get<MonthlySummary>(`${API_BASE}/developers/${encodeURIComponent(developerId)}/summary`, {
      params: { month },
    });
  }

  getRecentEvents(developerId: string, limit: number): Observable<EventPage> {
    return this.http.get<EventPage>(`${API_BASE}/developers/${encodeURIComponent(developerId)}/events`, {
      params: { limit },
    });
  }
}
