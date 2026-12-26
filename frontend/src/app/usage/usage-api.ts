import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { Observable } from 'rxjs';

import { API_BASE_URL } from './api-config';
import { CreateEventRequest, EventPage, MonthlySummary, SquadOverview, UsageEvent } from './usage.models';

@Service()
export class UsageApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  getSummary(developerId: string, month: string): Observable<MonthlySummary> {
    return this.http.get<MonthlySummary>(`${this.baseUrl}/developers/${encodeURIComponent(developerId)}/summary`, {
      params: { month },
    });
  }

  getRecentEvents(developerId: string, limit: number, nextToken?: string): Observable<EventPage> {
    const params: Record<string, string | number> = nextToken
      ? { limit, next_token: nextToken }
      : { limit };

    return this.http.get<EventPage>(`${this.baseUrl}/developers/${encodeURIComponent(developerId)}/events`, {
      params,
    });
  }

  getOverview(month: string, limit: number, nextToken?: string): Observable<SquadOverview> {
    const params: Record<string, string | number> = nextToken
      ? { month, limit, next_token: nextToken }
      : { month, limit };

    return this.http.get<SquadOverview>(`${this.baseUrl}/overview`, { params });
  }

  createEvent(payload: CreateEventRequest): Observable<UsageEvent> {
    return this.http.post<UsageEvent>(`${this.baseUrl}/events`, payload);
  }
}
