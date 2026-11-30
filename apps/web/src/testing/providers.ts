import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { authInterceptor } from '../app/core/auth.interceptor';
import { RUNTIME_CONFIG, type RuntimeConfig } from '../app/core/runtime-config';

export function testProviders(config: Partial<RuntimeConfig> = {}) {
  return [
    { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: '/api', environment: 'test', ...config } },
    provideRouter([]),
    provideHttpClient(withInterceptors([authInterceptor])),
    provideHttpClientTesting(),
  ];
}
