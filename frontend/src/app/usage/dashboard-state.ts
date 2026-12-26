import { HttpErrorResponse } from '@angular/common/http';

import { ApiErrorBody, MonthlySummary, SquadOverview, UsageEvent } from './usage.models';

export type LoadMoreState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string };

// Um estado por vez: o tipo impede combinações sem sentido, como estar
// carregando e com erro ao mesmo tempo.
export type DashboardState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'empty'; developerId: string }
  | { status: 'error'; messages: string[] }
  | {
      status: 'success';
      summary: MonthlySummary;
      events: UsageEvent[];
      nextToken?: string;
      loadMore: LoadMoreState;
    };

export type SubmitEventState =
  | { status: 'idle' }
  | { status: 'submitting' }
  | { status: 'success'; event: UsageEvent }
  | { status: 'error'; messages: string[] };

// stateFromError: 404 é "developer sem dados" (vazio), não falha. Para 400,
// mostra as mensagens que a API devolveu.
export function stateFromError(error: unknown, developerId: string): DashboardState {
  if (error instanceof HttpErrorResponse && error.status === 404) {
    return { status: 'empty', developerId };
  }
  return { status: 'error', messages: extractErrorMessages(error) };
}

export function extractErrorMessages(error: unknown): string[] {
  if (!(error instanceof HttpErrorResponse)) {
    return ['Erro inesperado.'];
  }
  if (error.status === 0) {
    return ['Não foi possível conectar à API.'];
  }
  if (error.status === 503) {
    return ['Serviço temporariamente indisponível no banco de dados (503).'];
  }
  const apiMessages = isApiErrorBody(error.error)
    ? error.error.errors.map((e) => (e.field ? `${e.field}: ${e.message}` : e.message))
    : [];
  return apiMessages.length > 0 ? apiMessages : [`A API respondeu com erro (${error.status}).`];
}

function isApiErrorBody(body: unknown): body is ApiErrorBody {
  return (
    typeof body === 'object' &&
    body !== null &&
    Array.isArray((body as { errors?: unknown }).errors)
  );
}

// Estado da visão do admin. Separado do DashboardState porque é outra
// pergunta: lá é "um developer num mês", aqui é "a squad num mês".
export type AdminState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; messages: string[] }
  | { status: 'success'; overview: SquadOverview; loadMore: LoadMoreState };
