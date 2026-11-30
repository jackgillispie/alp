# Security

## Reporting a vulnerability

Please report suspected vulnerabilities privately through GitHub's "Report a vulnerability"
(Security Advisories) for this repository. Do not open a public issue. We aim to acknowledge
reports within 3 business days.

## Safety-relevant defects

Wrong regulatory or safety output is treated as a security-severity issue. Examples: a missed
stop condition, a wrong classification, or a missing incompatibility. Report it the same way, with
the inputs used and the expected result with its citation.

## Controls in place

See [docs/architecture.md](docs/architecture.md#security) for the full list. In summary: Cognito
auth with MFA and PKCE; JWT validation at API Gateway; WAF, rate limits and strict security
headers at CloudFront; input validation and bounded payloads; no user data stored server-side;
encryption at rest with dedicated KMS keys for state and alerts; GitHub OIDC deploy roles scoped
per environment; CodeQL, npm audit, Trivy, tflint and Dependabot in CI.
