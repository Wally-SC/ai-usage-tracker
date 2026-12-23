import { InjectionToken } from '@angular/core';

// URL base da API. O navegador chama a API direto em :8080; a API libera a
// origem do frontend via CORS (CORS_ALLOWED_ORIGIN). Para apontar para outro
// endereço, troque o provider em app.config.ts:
//   { provide: API_BASE_URL, useValue: 'https://api.exemplo.com' }
export const API_BASE_URL = new InjectionToken<string>('api.base-url', {
  factory: () => 'http://localhost:8080',
});
