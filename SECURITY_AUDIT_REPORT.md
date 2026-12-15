# DBARS defensive security review

15 December 2026 · codex/security-hardening · baseline 8a797eb · local candidate

**Decision: hold deployment pending the checklist.** This report covers code and local regression evidence. It does not certify production or ASVS compliance.

## Scope and method

Render inventory identified dbars-bengaluru (static) and dbars-commuter (web). The hosted Graphify index described 7b04a7d. The workspace graph and earlier draft diverged from the deployed release. The candidate was based on the release, carrying forward relevant draft controls and adapting them to current account checks and the mounted API. Graphify local code extraction produced 2,179 nodes and 4,934 edges across 124 communities. Counts are structural, not coverage percentages.

Used the local Cloudflare [security-audit skill](https://github.com/cloudflare/security-audit-skill) adviser, the existing threat model, code graph, manual boundary review and isolated regression tests. Its suggested full profile was approximately 60 agents and 1.2 hours. This was a scoped defensive review without independent multi-agent validation or exhaustive dependency source analysis. The source inventory spanned the application, API, tests, workflows and deployment files. Manual review focused on trust boundaries. No live attack traffic, real mailbox test or production database operations were performed.

## Controls and evidence

| Area | Candidate behavior | Evidence and remaining verification |
| --- | --- | --- |
| Authentication | Verify JWT header, signature, expiry and type. Require active account, matching session version and current role. Support legacy verification and upgrade to PBKDF2-SHA256 with 600,000 iterations using a conditional update. | Token, activity and hardening tests. Validate actual legacy staff accounts on a sanitized staging copy. Verify login CPU under load. |
| Authorization | Keep commuter and staff guards. Prevent self-deactivation using canonical IDs. Increment session version when disabling accounts. | Staff, activity and self-deactivation tests. Verify concurrent admin operations in staging. |
| Enrollment and recovery | Separate code purposes, TTL index, retry and resend budgets, version-bound recovery and single-use consumption. | Commuter tests use test doubles. Verify index creation and provider delivery independently. |
| API availability | Mounted paths, per-process quotas, bounded body reads including streamed writes, exact fleet exemption from ordinary rate limits. | Rate-limit and body tests. Verify proxy identity and real fleet sizes. State is process-local. |
| Data and privacy | Typed login input, escaped Mongo search, bounded filters and projections, generic internal errors and validation responses without raw input. No SQL engine was identified. | Validation tests and source review. Review retention of locations, contacts, trip links and audit IDs. |
| Browser | Explicit CORS, bearer authentication, conservative CSP, restricted phone links, framing and MIME headers, no-store for sensitive API responses. | CORS, headers and contact tests, frontend build. CSP does not yet restrict all scripts. Browser tokens remain accessible to same-origin JavaScript. |
| Operational auditing | Record failed logins without attempted credentials, reset completion, account creation and status changes. Restrict audit reads. Limit HTTP client URL logging. | Failed-login regression and source review. Persistence is best effort. Verify access, retention, outage alerts and platform log redaction. |
| Hosting | Production configuration rejects short signing secrets and unsafe origins. Render blueprint sets production mode. Compose binds local ports to loopback. Production image retains non-root execution. | Production-mode tests, YAML parsing and Compose validation. Live settings, redirects, TLS and static response headers are unverified. |

## Verification record

- 262 tests passed with one warning in 176.66 seconds. The local run used an isolated unavailable Mongo address, synthetic account fixtures, the release route catalogue, low-memory mode and default account seeding disabled.
- Frontend TypeScript and Vite production bundle passed using existing local dependencies and generated catalogue data. A fresh lockfile install remains a CI gate.
- Workflow YAML parsed, Docker Compose configuration validated and Git whitespace checks ran. The missing accuracy script reference was removed. The existing six accuracy tests remain in the full suite.
- Archify prepared both analyses. Backend has one package-level dependency cycle involving API and authentication, 14 warnings and 28 informational items. Frontend has 11 warnings and 6 informational items. These are structural signals, not confirmed security defects.

## Remaining gates

1. Before merge, verify hosted CI results for secret history, code, npm, Python, Docker configuration and the runtime image. No scanner pass is claimed. Docker engine was unavailable locally. Resolve or document every release-blocking result and pin trusted action and image digests. Python requirements mix exact pins with open ranges, including the Mongo driver. Verify resolution and plan a tested driver migration separately. The npm lockfile is retained.
2. Before rollout, establish rollback compatibility for upgraded password hashes, validate production secrets and database privileges, restrict network ingress, confirm proxy client identity and set static headers. Use a staging database and synthetic users. Review mail recovery for privileged users and require strong mailbox protection.
3. Before scaling, plan shared throttling, audit retention and observable failure handling. Current refresh tokens are version-revocable, with no single-use refresh-token ledger. Browser GPS cannot establish physical presence by itself.
4. Review the remaining browser script policy and token storage design together. Moving to cookie sessions would change the API and CSRF model. Schedule independent review of third-party widgets, stored content and less frequently used integrations.

## Reference choices

[OWASP ASVS](https://github.com/OWASP/ASVS) and [Cheat Sheets](https://github.com/OWASP/CheatSheetSeries) informed the control review. [OpenAI skills](https://github.com/openai/skills) and [Codex Security](https://github.com/openai/codex-security) informed review organization. The workflows use [Semgrep](https://github.com/semgrep/semgrep), [Gitleaks](https://github.com/gitleaks/gitleaks) and [Trivy](https://github.com/aquasecurity/trivy). [ZAP](https://github.com/zaproxy/zaproxy) was considered for an isolated passive review with synthetic traffic. It was not run against public services.
