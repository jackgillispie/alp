import { InjectionToken } from '@angular/core';

export interface AuthConfig {
  /** Cognito managed login domain, e.g. https://alp-prod.auth.us-east-1.amazoncognito.com */
  domain: string;
  clientId: string;
  scopes: string[];
}

/**
 * Settings that differ per environment. Served as /config.json, written by the deploy pipeline
 * from Terraform outputs, so one build artifact is promoted unchanged from dev to prod.
 */
export interface RuntimeConfig {
  apiBaseUrl: string;
  environment: string;
  auth?: AuthConfig;
}

export const DEFAULT_CONFIG: RuntimeConfig = { apiBaseUrl: '/api', environment: 'local' };

export const RUNTIME_CONFIG = new InjectionToken<RuntimeConfig>('RUNTIME_CONFIG');

export async function loadRuntimeConfig(fetchFn: typeof fetch = fetch): Promise<RuntimeConfig> {
  try {
    const res = await fetchFn('/config.json', { cache: 'no-store' });
    if (!res.ok) return DEFAULT_CONFIG;
    return { ...DEFAULT_CONFIG, ...((await res.json()) as Partial<RuntimeConfig>) };
  } catch {
    return DEFAULT_CONFIG;
  }
}
