# ALP Field Chemist

Decision support for hazardous waste field chemists: identify a chemical, see its EPA and DOT
regulatory profile, plan safe field tests for unknowns, and check lab packs before they leave the
site. It's built as the first module of a wider platform for transporters, generators, TSDFs and
brokers.

> Decision support for trained personnel. Every result shows its basis and citation; the person
> at the container, the SDS and company procedures govern. Provided as is, with no liability for
> decisions made using it; see the [Disclaimer](#disclaimer).

## What it does

| Need                  | How                                                                                                                                                                                                                                                                                      |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identify by **name**  | PubChem lookup with type-ahead → assessment                                                                                                                                                                                                                                              |
| Identify by **ID**    | CAS (check-digit validated), UN/NA number, RCRA waste code, PubChem CID                                                                                                                                                                                                                  |
| Identify by **photo** | On-device OCR of the label (tesseract.js); extracted CAS numbers are kept only if their check digit is valid; the chemist picks what to search. Photos never leave the device.                                                                                                           |
| Regulatory profile    | RCRA P/U listing (40 CFR 261.33), toxicity characteristic constituents (261.24), DOT Hazardous Materials Table entries (172.101), RQ (App. A), marine pollutants (App. B), Class 3 packing group from flash/boiling point (173.120–121), PIH flags, GHS hazards and compatibility groups |
| **Unknowns**          | Stop conditions (crystals at cap, bulging, radiation, cylinders…), PPE, ordered hazard categorization tests with SW-846 lab confirmation methods, then interpretation of results into RCRA characteristics (D001–D003), hazard categories and candidate n.o.s. descriptions              |
| **Packing**           | Lab pack checks against 49 CFR 173.12(b), chemical compatibility (40 CFR 264.316(d), EPA-600/2-80-076 groups) and highway segregation (177.848). Runs offline.                                                                                                                           |

## Repository layout

```
packages/domain   Pure TypeScript rules and regulatory data (no framework, ~99% test coverage)
  src/data          Generated from eCFR; committed so every regulatory change is a reviewed diff
  scripts/          eCFR importer
apps/api          Hono HTTP API → AWS Lambda; PubChem client with caching and rate limiting
apps/web          Angular 21 PWA (signals, zoneless, standalone), WCAG 2.2 AA target
infra/            Terraform: bootstrap (state + GitHub OIDC), modules, envs/dev, envs/prod
docs/             Architecture, decisions, regulatory data coverage
.github/          CI, deploy, monthly regulatory data refresh, CodeQL, Dependabot
```

## Getting started

Requires Node.js 22.12+ (see `.nvmrc`).

```bash
npm install
npm run build --workspace @alp/domain   # API and web consume the built domain package
npm run dev:api                          # http://localhost:3000/api  (terminal 1)
npm run dev:web                          # http://localhost:4300      (terminal 2, proxies /api)
```

Locally there is no sign-in (no `/config.json`), and lookups are cached in memory. Development,
tests and CI need no AWS account: the deploy job stays off until the repository variable
`DEPLOY_ENABLED` is set (see [infra/README.md](infra/README.md)).

## Common commands

```bash
npm test               # all unit tests with coverage thresholds (domain, api, web)
npm run lint           # ESLint incl. Angular template accessibility rules
npm run typecheck
npm run format         # Prettier
npm run build          # domain → API Lambda bundle → web production build
npm run data:import    # re-import regulatory tables from eCFR (review the diff!)
```

## Deployment

AWS, serverless, defined in Terraform; see [infra/README.md](infra/README.md). Pushing to `main`
runs CI and deploys to **dev**. **prod** deploys are a manual workflow run gated by the GitHub
`prod` environment. Expected running cost for a small team is a few US dollars a month in dev and
roughly $10–20 in prod (WAF and KMS keys dominate); see [docs/architecture.md](docs/architecture.md#cost).

## Documentation

- [Architecture and decisions](docs/architecture.md)
- [Regulatory data: sources, coverage, limits, update process](docs/regulatory-data.md)
- [Infrastructure runbook](infra/README.md)
- [Security](SECURITY.md)
- [Contributing](CONTRIBUTING.md)

## License

Licensed under the [Apache License, Version 2.0](LICENSE).

## Disclaimer

This software is provided **"as is", without warranty of any kind**, express or implied, as set
out in sections 7 and 8 of the [license](LICENSE). The authors and contributors are **not liable
for any decision made, or action taken, using this software or its output**, including
classification, labeling, packaging, segregation, field testing and shipping decisions, or for
any resulting injury, damage, fine or loss.

The software is decision support for trained personnel. It is not legal or regulatory advice and
does not replace the regulations themselves, the safety data sheet, your company's procedures,
or the judgment of the qualified person at the container. Regulatory data can be out of date or
incomplete; check every result against its cited source before you act on it.
