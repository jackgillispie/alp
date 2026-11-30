# Architecture

## Overview

```
 Field device (phone/tablet/laptop)                       AWS (one region + us-east-1 for WAF)
┌──────────────────────────────────┐   HTTPS   ┌──────────────────────────────────────────────┐
│ Angular PWA                      │──────────▶│ CloudFront ── WAF (prod) ── security headers │
│  • domain rules run on-device:   │           │   │ /*           │ /api/*                     │
│    field test plans, lab pack,   │           │   ▼              ▼                            │
│    segregation, label parsing    │           │ S3 (private,   API Gateway HTTP API           │
│  • tesseract.js OCR (WASM)       │           │   OAC)          │ JWT authorizer (Cognito)    │
│  • service worker: offline shell │           │                 ▼                             │
│    + cached lookups              │           │               Lambda (Node 22, arm64)         │
└───────────────┬──────────────────┘           │                 │  domain rules + datasets    │
                │ OAuth2 code + PKCE           │                 ├──▶ DynamoDB cache (TTL)     │
                ▼                              │                 └──▶ PubChem (NIH, free)      │
        Cognito managed login ◀────────────────┤ Cognito user pool, groups = platform roles     │
                                               │ CloudWatch alarms → SNS (CMK) ; AWS Budget     │
                                               └──────────────────────────────────────────────┘
 Build time: eCFR API ──▶ packages/domain/src/data/*.json (reviewed PR, monthly)
```

### Components

- **`packages/domain`** holds all regulatory and safety logic as pure functions over typed data,
  with no I/O. The same code runs in the browser (offline) and in Lambda, so the two can never
  disagree. It has the highest test coverage in the repo, and it is the part a future
  generator/TSDF/broker module would reuse.
- **Regulatory datasets** are parsed from the official eCFR XML by `scripts/import-ecfr.ts`. They
  are committed with their citation and eCFR date. A scheduled workflow re-imports them monthly
  and opens a PR, and integrity tests check hard-coded references (e.g. n.o.s. UN numbers and
  classes) against the imported table.
- **`apps/api`** is a Hono app (portable: Lambda, Node, containers) that adds what the browser
  can't do alone: PubChem lookups with caching (memory → DynamoDB), a 5 req/s throttle that
  respects PubChem's usage policy, retries, and authenticated access. All inputs are
  zod-validated and bounded.
- **`apps/web`** is an Angular 21 PWA. Pages are lazy-loaded, about 94 KB is transferred on
  first load, and OCR is loaded only when used.

## Decisions

| #   | Decision                                                                    | Why                                                                                                                                        | Trade-off                                                                                                                                          |
| --- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Serverless on AWS** (Lambda, HTTP API, DynamoDB on-demand, S3/CloudFront) | Pay-per-use, near-zero idle cost, no servers to patch                                                                                      | Cold starts (~300 ms); vendor coupling, kept to thin adapters in `apps/api/src/config.ts` and `lambda.ts`                                          |
| 2   | **One TypeScript domain package** shared by web and API                     | Rules run offline in the field and on the server identically                                                                               | Domain must stay framework-free                                                                                                                    |
| 3   | **Regulations imported from eCFR, committed as JSON**                       | Authoritative source; every change reviewable; no runtime dependency on eCFR                                                               | Monthly lag; an importer change needs care when GPO changes table markup (integrity tests catch it)                                                |
| 4   | **PubChem as the chemical data source**                                     | Free, no key, broad coverage, includes CAS, GHS, UN numbers, flash/boiling points                                                          | GHS data is aggregated from many notifiers. Shown as hazards to investigate, never as a classification                                             |
| 5   | **On-device OCR** instead of a cloud vision API                             | Photos never leave the device (privacy, chain of custody), works offline, zero per-image cost                                              | Lower accuracy than cloud OCR. Mitigated by CAS check-digit validation and the user confirming what to search                                      |
| 6   | **Same-origin API via CloudFront `/api/*`**                                 | No CORS, one place for WAF and security headers, simpler CSP                                                                               | API Gateway is still reachable directly, but every non-health route requires a JWT                                                                 |
| 7   | **Cognito with groups as roles**                                            | Managed MFA, PKCE, admin-provisioned accounts; groups (`transporter`, `generator`, `tsdf`, `broker`, `admin`) ready for the wider platform | Tokens in `sessionStorage` (cleared on tab close). A backend-for-frontend with httpOnly cookies is the upgrade path if threat modeling requires it |
| 8   | **Conservative rule outputs**                                               | A missed hazard is worse than an extra check                                                                                               | More "possible"/"warning" results; each one states why                                                                                             |

## Safety model

- Each finding has a **certainty** (`meets`, `possible`, `not-met`, `unknown`), a **basis**, and a
  **citation**. Untested properties stay `unknown`; they are never assumed safe.
- **Stop conditions** (radiation, crystals at the closure, bulging/warm containers, cylinders,
  pyrophorics, explosives, infectious material, active releases) end field testing in the plan.
  After that only non-invasive steps are shown.
- The test sequence puts the peroxide test before any test that adds energy (water, flame), and
  skips flame tests for suspected oxidizers.
- Name-only regulatory matches are labeled as such; CAS matches are authoritative.

## Security

- **Edge.** TLS 1.2+, HSTS (preload), strict CSP (no inline script; `wasm-unsafe-eval` only for
  OCR), `frame-ancestors 'none'`, nosniff, restrictive Permissions-Policy, optional geo
  restriction. WAF in prod: AWS common rules, known bad inputs, per-IP rate limit.
- **Auth.** Cognito with admin-only sign-up, MFA (required in prod), and OAuth2 code + PKCE. API
  Gateway validates JWTs before Lambda runs. Open-redirect protection on login return paths.
- **API.** zod validation with size limits, a 64 KB body limit, generic error messages,
  `requestId` on every response and log line, and no user input in logs (route patterns only).
  Throttling happens at API Gateway, and reserved concurrency caps spend.
- **Data.** No user-entered data is stored server-side. The cache holds only public PubChem
  responses. Encryption at rest is everywhere: the state and alert topics use dedicated KMS keys
  with rotation.
- **Supply chain and CI.** GitHub OIDC with per-environment roles (no stored keys), name-scoped
  IAM, npm audit, CodeQL, Trivy IaC scan, tflint, Dependabot, and subresource integrity on
  bundles.

## Accessibility

Target: WCAG 2.2 AA, plus field conditions (gloves, sunlight, one hand).

- Touch targets are at least 48 px, with high-contrast light and dark themes. Severity is always
  shown as text and icon, never color alone.
- Semantic landmarks, a skip link, labeled controls, fieldsets and legends, and table
  captions/scopes.
- `aria-live` regions announce results, and focus moves to new content (test plans, results).
- Reduced-motion support and print styles.
- Automated: angular-eslint template accessibility rules (errors) and axe-core checks in every page
  test. Color contrast is reviewed manually because jsdom can't compute it.

## Cost

Rough monthly estimate for a small team (≈50 users, ≈20k API calls). Check against current AWS
pricing.

| Item                                          | dev                     | prod           |
| --------------------------------------------- | ----------------------- | -------------- |
| Lambda, API Gateway, DynamoDB, S3, CloudFront | < $1 (mostly free tier) | ~$1–3          |
| Cognito Essentials (≤ 10k MAU)                | $0                      | $0             |
| KMS keys (alerts; state key shared)           | $1                      | $1 (+$1 state) |
| WAF (web ACL + 3 rules + requests)            | —                       | ~$8–9          |
| CloudWatch logs and alarms                    | < $1                    | ~$1–2          |
| **Total**                                     | **≈ $1–3**              | **≈ $12–17**   |

Guardrails: AWS Budgets alerts at 80% forecast and 100% actual, Lambda reserved concurrency, API
throttling, CloudFront PriceClass_100, log retention limits, and noncurrent object expiry.

## Extending to the wider platform

- New roles already exist as Cognito groups. Authorize per route in the API by reading
  `cognito:groups` from the JWT claims (`c.env.event.requestContext.authorizer.jwt.claims`).
- Persisted records (waste profiles, manifests, lab pack inventories) should get their own
  DynamoDB tables or Aurora Serverless, owned by a new module, plus an audit trail.
- Candidate integrations: EPA e-Manifest API (requires registration), EPA CompTox (free key),
  and the CAMEO Chemicals reactivity data.
