import { HttpErrorResponse } from '@angular/common/http';

import { ApiErrorBody, MonthlySummary, UsageEvent } from './usage.models';

// Um estado por vez: o tipo impede combinações sem sentido, como estar
// carregando e com erro ao mesmo tempo.
export type DashboardState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'empty'; developerId: string }
  | { status: 'error'; messages: string[] }
  | { status: 'success'; summary: MonthlySummary; events: UsageEvent[] };

// stateFromError: 404 é "developer sem dados" (vazio), não falha. Para 400,
// mostra as mensagens que a API devolveu.
export function stateFromError(error: unknown, developerId: string): DashboardState {
  if (!(error instanceof HttpErrorResponse)) {
    return { status: 'error', messages: ['Erro inesperado.'] };
  }
  if (error.status === 404) {
    return { status: 'empty', developerId };
  }
  if (error.status === 0) {
    return { status: 'error', messages: ['Não foi possível conectar à API.'] };
  }
  const apiMessages = isApiErrorBody(error.error)
    ? error.error.errors.map((e) => (e.field ? `${e.field}: ${e.message}` : e.message))
    : [];
  return {
    status: 'error',
    messages: apiMessages.length > 0 ? apiMessages : [`A API respondeu com erro (${error.status}).`],
  };
}

function isApiErrorBody(body: unknown): body is ApiErrorBody {
  return (
    typeof body === 'object' &&
    body !== null &&
    Array.isArray((body as { errors?: unknown }).errors)
  );
}
