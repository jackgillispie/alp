import { Injectable, computed, inject, signal } from '@angular/core';
import { RUNTIME_CONFIG } from './runtime-config';

interface Tokens {
  accessToken: string;
  idToken: string;
  refreshToken?: string;
  /** Epoch milliseconds. */
  expiresAt: number;
}

const TOKENS_KEY = 'alp.auth.tokens';
const PKCE_KEY = 'alp.auth.pkce';
export const CALLBACK_PATH = '/auth/callback';

const base64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

function randomString(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

function decodeJwt(token: string): Record<string, unknown> {
  try {
    const payload = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** sessionStorage can throw (privacy modes, storage disabled); auth then lasts for the page only. */
const storage = {
  get(key: string): string | null {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      sessionStorage.setItem(key, value);
    } catch {
      /* in-memory only */
    }
  },
  remove(key: string) {
    try {
      sessionStorage.removeItem(key);
    } catch {
      /* nothing stored */
    }
  },
};

/**
 * OAuth 2.0 authorization code flow with PKCE against Amazon Cognito managed login. No client
 * secret is used (public client). Tokens live in sessionStorage, so they are cleared when the tab
 * closes; the strict Content-Security-Policy set at CloudFront is the main XSS mitigation.
 * Auth is disabled entirely when the runtime config has no `auth` block (local development).
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly config = inject(RUNTIME_CONFIG);
  private readonly tokens = signal<Tokens | null>(this.restore());

  readonly enabled = !!this.config.auth;
  readonly signedIn = computed(() => !this.enabled || this.tokens() !== null);
  readonly claims = computed(() => {
    const t = this.tokens();
    return t ? decodeJwt(t.idToken) : {};
  });
  readonly email = computed(() => (this.claims()['email'] as string | undefined) ?? null);
  /** Cognito groups map to platform roles: transporter, generator, tsdf, broker, admin. */
  readonly groups = computed(() => (this.claims()['cognito:groups'] as string[] | undefined) ?? []);

  /** Navigation to the hosted login page; the browser leaves the app. */
  navigate: (url: string) => void = (url) => window.location.assign(url);

  private restore(): Tokens | null {
    const raw = storage.get(TOKENS_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Tokens;
    } catch {
      return null;
    }
  }

  private redirectUri(): string {
    return `${window.location.origin}${CALLBACK_PATH}`;
  }

  async login(returnTo = '/'): Promise<void> {
    const auth = this.config.auth;
    if (!auth) return;
    const verifier = randomString(48);
    const state = randomString(16);
    const challenge = base64url(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
    );
    storage.set(PKCE_KEY, JSON.stringify({ verifier, state, returnTo }));
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: auth.clientId,
      redirect_uri: this.redirectUri(),
      scope: auth.scopes.join(' '),
      code_challenge_method: 'S256',
      code_challenge: challenge,
      state,
    });
    this.navigate(`${auth.domain}/oauth2/authorize?${params}`);
  }

  /** Complete the redirect from the login page. Returns the path to continue to. */
  async handleCallback(search: string, fetchFn: typeof fetch = fetch): Promise<string> {
    const auth = this.config.auth;
    const params = new URLSearchParams(search);
    const saved = storage.get(PKCE_KEY);
    storage.remove(PKCE_KEY);
    if (!auth || !saved) throw new Error('No login in progress');
    const { verifier, state, returnTo } = JSON.parse(saved) as {
      verifier: string;
      state: string;
      returnTo: string;
    };
    if (params.get('error'))
      throw new Error(params.get('error_description') ?? params.get('error')!);
    if (params.get('state') !== state) throw new Error('Login state mismatch');
    const code = params.get('code');
    if (!code) throw new Error('Missing authorization code');

    await this.exchange(fetchFn, {
      grant_type: 'authorization_code',
      client_id: auth.clientId,
      code,
      redirect_uri: this.redirectUri(),
      code_verifier: verifier,
    });
    // Only allow app-relative return paths to prevent open redirects.
    return returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/';
  }

  /** A valid access token, refreshing it first if it expires within a minute. */
  async accessToken(fetchFn: typeof fetch = fetch): Promise<string | null> {
    const t = this.tokens();
    if (!t) return null;
    if (t.expiresAt - 60_000 > Date.now()) return t.accessToken;
    if (!t.refreshToken || !this.config.auth) {
      this.clear();
      return null;
    }
    try {
      await this.exchange(fetchFn, {
        grant_type: 'refresh_token',
        client_id: this.config.auth.clientId,
        refresh_token: t.refreshToken,
      });
      return this.tokens()?.accessToken ?? null;
    } catch {
      this.clear();
      return null;
    }
  }

  logout(): void {
    this.clear();
    const auth = this.config.auth;
    if (!auth) return;
    const params = new URLSearchParams({
      client_id: auth.clientId,
      logout_uri: window.location.origin + '/',
    });
    this.navigate(`${auth.domain}/logout?${params}`);
  }

  clear(): void {
    storage.remove(TOKENS_KEY);
    this.tokens.set(null);
  }

  private async exchange(fetchFn: typeof fetch, body: Record<string, string>): Promise<void> {
    const res = await fetchFn(`${this.config.auth!.domain}/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body),
    });
    if (!res.ok) throw new Error(`Token request failed (${res.status})`);
    const json = (await res.json()) as {
      access_token: string;
      id_token: string;
      refresh_token?: string;
      expires_in: number;
    };
    const tokens: Tokens = {
      accessToken: json.access_token,
      idToken: json.id_token,
      // Refresh responses don't include a new refresh token; keep the existing one.
      refreshToken: json.refresh_token ?? this.tokens()?.refreshToken,
      expiresAt: Date.now() + json.expires_in * 1000,
    };
    storage.set(TOKENS_KEY, JSON.stringify(tokens));
    this.tokens.set(tokens);
  }
}
