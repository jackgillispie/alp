import { HttpClient } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testProviders } from '../../testing/providers';
import { AuthService } from './auth.service';
import { DEFAULT_CONFIG, loadRuntimeConfig } from './runtime-config';

const auth = {
  domain: 'https://login.example.com',
  clientId: 'client-123',
  scopes: ['openid', 'email'],
};
const jwt = (claims: object) => `h.${btoa(JSON.stringify(claims)).replace(/=+$/, '')}.s`;
const tokenResponse = (over: object = {}) =>
  new Response(
    JSON.stringify({
      access_token: 'access-1',
      id_token: jwt({ email: 'chem@example.com', 'cognito:groups': ['transporter'] }),
      refresh_token: 'refresh-1',
      expires_in: 3600,
      ...over,
    }),
    { status: 200 },
  );

function setup(withAuth = true) {
  TestBed.configureTestingModule({ providers: testProviders(withAuth ? { auth } : {}) });
  const service = TestBed.inject(AuthService);
  const navigate = vi.fn();
  service.navigate = navigate;
  return { service, navigate };
}

describe('AuthService', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => TestBed.resetTestingModule());

  it('is disabled and signed in without auth config', async () => {
    const { service, navigate } = setup(false);
    expect(service.enabled).toBe(false);
    expect(service.signedIn()).toBe(true);
    await service.login();
    service.logout();
    expect(navigate).not.toHaveBeenCalled();
    expect(await service.accessToken()).toBeNull();
  });

  it('starts an authorization code + PKCE login', async () => {
    const { service, navigate } = setup();
    expect(service.signedIn()).toBe(false);
    await service.login('/pack');
    const url = new URL(navigate.mock.calls[0]![0] as string);
    expect(url.origin + url.pathname).toBe('https://login.example.com/oauth2/authorize');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get('scope')).toBe('openid email');
  });

  it('completes the callback, exposes claims, and returns only app-relative paths', async () => {
    const { service, navigate } = setup();
    await service.login('/pack');
    const state = new URL(navigate.mock.calls[0]![0] as string).searchParams.get('state');
    const fetchFn = vi.fn().mockResolvedValue(tokenResponse());
    const next = await service.handleCallback(`?code=abc&state=${state}`, fetchFn);
    expect(next).toBe('/pack');
    const body = fetchFn.mock.calls[0]![1].body as URLSearchParams;
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code_verifier')).toMatch(/^[A-Za-z0-9_-]{64}$/);
    expect(service.signedIn()).toBe(true);
    expect(service.email()).toBe('chem@example.com');
    expect(service.groups()).toEqual(['transporter']);
    expect(await service.accessToken()).toBe('access-1');

    await service.login('//evil.example');
    const state2 = new URL(navigate.mock.calls[1]![0] as string).searchParams.get('state');
    expect(
      await service.handleCallback(
        `?code=abc&state=${state2}`,
        vi.fn().mockResolvedValue(tokenResponse()),
      ),
    ).toBe('/');
  });

  it('rejects a state mismatch, provider errors and missing codes', async () => {
    const { service } = setup();
    await service.login();
    await expect(service.handleCallback('?code=abc&state=wrong')).rejects.toThrow(/state/);
    await expect(service.handleCallback('?code=abc')).rejects.toThrow(/No login/);
    await service.login();
    await expect(service.handleCallback('?error=access_denied')).rejects.toThrow(/access_denied/);
    await service.login();
    const state = JSON.parse(sessionStorage.getItem('alp.auth.pkce')!).state;
    await expect(service.handleCallback(`?state=${state}`)).rejects.toThrow(/code/);
  });

  it('refreshes expiring tokens and signs out on failure', async () => {
    const { service, navigate } = setup();
    sessionStorage.setItem(
      'alp.auth.tokens',
      JSON.stringify({
        accessToken: 'old',
        idToken: jwt({}),
        refreshToken: 'r',
        expiresAt: Date.now() + 1000,
      }),
    );
    TestBed.resetTestingModule();
    const { service: s2 } = setup();
    const ok = vi
      .fn()
      .mockResolvedValue(tokenResponse({ access_token: 'new', refresh_token: undefined }));
    expect(await s2.accessToken(ok)).toBe('new');
    expect(JSON.parse(sessionStorage.getItem('alp.auth.tokens')!).refreshToken).toBe('r');

    sessionStorage.setItem(
      'alp.auth.tokens',
      JSON.stringify({ accessToken: 'old', idToken: jwt({}), refreshToken: 'r', expiresAt: 0 }),
    );
    TestBed.resetTestingModule();
    const { service: s3 } = setup();
    expect(
      await s3.accessToken(vi.fn().mockResolvedValue(new Response('', { status: 400 }))),
    ).toBeNull();
    expect(s3.signedIn()).toBe(false);

    service.logout();
    expect(navigate.mock.calls.at(-1)![0]).toMatch(
      /^https:\/\/login\.example\.com\/logout\?client_id=client-123/,
    );
  });

  it('adds bearer tokens to API calls only', async () => {
    sessionStorage.setItem(
      'alp.auth.tokens',
      JSON.stringify({ accessToken: 'tok', idToken: jwt({}), expiresAt: Date.now() + 3_600_000 }),
    );
    setup();
    const http = TestBed.inject(HttpClient);
    const ctrl = TestBed.inject(HttpTestingController);
    http.get('/api/v1/identify').subscribe();
    http.get('https://other.example/x').subscribe();
    await new Promise((r) => setTimeout(r));
    expect(ctrl.expectOne('/api/v1/identify').request.headers.get('Authorization')).toBe(
      'Bearer tok',
    );
    expect(ctrl.expectOne('https://other.example/x').request.headers.has('Authorization')).toBe(
      false,
    );
  });

  it('re-authenticates on 401', async () => {
    sessionStorage.setItem(
      'alp.auth.tokens',
      JSON.stringify({ accessToken: 'tok', idToken: jwt({}), expiresAt: Date.now() + 3_600_000 }),
    );
    const { service, navigate } = setup();
    const http = TestBed.inject(HttpClient);
    const ctrl = TestBed.inject(HttpTestingController);
    const error = vi.fn();
    http.get('/api/v1/identify').subscribe({ error });
    await new Promise((r) => setTimeout(r));
    ctrl.expectOne('/api/v1/identify').flush('', { status: 401, statusText: 'Unauthorized' });
    await new Promise((r) => setTimeout(r));
    expect(error).toHaveBeenCalled();
    expect(service.signedIn()).toBe(false);
    expect(navigate).toHaveBeenCalled();
  });
});

describe('loadRuntimeConfig', () => {
  it('merges /config.json over defaults and falls back when missing', async () => {
    const ok = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ environment: 'prod', auth })));
    expect(await loadRuntimeConfig(ok)).toEqual({ apiBaseUrl: '/api', environment: 'prod', auth });
    expect(
      await loadRuntimeConfig(vi.fn().mockResolvedValue(new Response('', { status: 404 }))),
    ).toEqual(DEFAULT_CONFIG);
    expect(await loadRuntimeConfig(vi.fn().mockRejectedValue(new Error('offline')))).toEqual(
      DEFAULT_CONFIG,
    );
  });
});
