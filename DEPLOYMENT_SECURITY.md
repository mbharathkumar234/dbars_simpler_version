# Production deployment checklist

Use this as a release gate. The candidate branch has no authority over live Render configuration until reviewed and deployed.

## Before merging

- [ ] Review the diff against 8a797eb and require passing CI and Security jobs on the final commit. Enable private security reporting and branch protection. Confirm runner allowance before enabling workflows. No paid service is required by the application changes.
- [ ] Check scanner versions, Docker tags and GitHub Actions against trusted releases. Pin verified digests and runner actions. Triage advisories on the resolved Python environment and npm lockfile. The dependency jobs contact public registries. Use hosted ephemeral runners without production credentials.
- [ ] Back up Atlas and rehearse restoration on isolated data. Inventory active roles and staff mailbox ownership. Confirm a unique account email index, code expiry index, role and token version compatibility. Avoid duplicate records during rollout.
- [ ] **Prepare rollback before first login.** The old release only understands its legacy password representation. Successful logins upgrade hashes. Maintain a rollback build with the dual-format verifier and session-version checks. Never roll back by restoring an old user collection over newer passwords or votes.
- [ ] Build the production image from deployment/Dockerfile and test its unprivileged runtime, health check and writable paths. Compose is local development only. Loopback MongoDB there has no authentication and must never hold real records.

## Render web service

- [ ] Set ENV=production and CORS_ORIGINS=https://dbars-bengaluru.onrender.com. List additional approved HTTPS origins explicitly, separated by commas. No path, trailing slash or wildcard. Existing manual services require dashboard settings even when render.yaml changes.
- [ ] Keep the existing strong JWT_SECRET_KEY in the secret store. Require at least 32 random bytes of entropy. Startup checks string length only. Coordinate any rotation. Set SEED_DEFAULT_ADMIN=false. Use no default passwords.
- [ ] Set MONGO_URI with TLS and MONGO_DB_NAME to the correct database. Restrict Atlas to the required Render egress ranges. Use one scoped database user with only needed collection and index privileges. Verify backups and expiry on a staging database.
- [ ] Keep BREVO_API_KEY and BREVO_SENDER_EMAIL server-side. Confirm approved outbound IPs and verified sender. Check GOOGLE_CLIENT_ID against exact OAuth origins. Restrict optional mapping credentials to required APIs, quota and backend addresses. Disable unused integrations.
- [ ] Enforce HTTP to HTTPS redirects at the hosting edge. Validate TLS, HSTS and the public hostname before rollout. Verify which proxy normalizes client addresses. Keep TRUST_PROXY_HEADERS=false unless a trusted proxy appends a verified address and direct access is blocked. Verify isolation between two client networks before launch.
- [ ] Test RATE_LIMIT_PER_MINUTE=120, AUTH_RATE_LIMIT_PER_MINUTE=20 and MAX_REQUEST_BODY_BYTES=1048576 for legitimate users including shared Wi-Fi and fleet batches. Limits are per process. Add a shared limit before scaling out. Monitor 413, 429, 5xx and authentication latency.

## Render Static Site

- [ ] Use VITE_API_URL=https://dbars-commuter.onrender.com/dbars-api. No server secrets in VITE variables. Serve SPA rewrites and cache only versioned public files.
- [ ] Configure response headers on /* in Render. Use X-Content-Type-Options nosniff, X-Frame-Options DENY, Referrer-Policy strict-origin-when-cross-origin, Permissions-Policy geolocation=(self), microphone=(self), camera=(), Cross-Origin-Opener-Policy same-origin-allow-popups and Content-Security-Policy base-uri 'self'; object-src 'none'; frame-ancestors 'none'. Enable HSTS after verifying TLS. Backend headers cannot protect the separate static origin.
- [ ] Stage stricter script policy in report-only mode. Inventory Vite inline preloads, fonts, Google Identity, tiles, workers, map and PDF viewers. Test mobile Google popup and geolocation before enforcing. Do not publish sensitive CSP reports.

## Release and recovery

- [ ] Test a synthetic staging user through registration, Google, password login and real mailbox recovery. Confirm revoked tokens fail. Verify /ready, allowed and disallowed preflights, QR /vote, public /predict, favourites, 50 m checks, duplicate votes, trip sharing and both staff dashboards. Confirm logs exclude codes, URLs with keys and location data.
- [ ] Confirm privacy notice, retention and deletion procedures before collecting commuter data. Restrict audit reads, set archival policy and test restores. Set monitoring thresholds and an incident contact.
- [ ] Approve and deploy the compatible backend first, then the frontend. Preserve the previous frontend bundle. On regressions pause writes if needed, switch to the compatible recovery build, verify counts and reconcile writes. Never use production votes as test traffic.

## PWA release checks

- [ ] Run the production build and python qa/install.py. Verify the manifest, all four icons, /sw.js and /vote return their intended content over HTTPS.
- [ ] Confirm the installed app retains its /vote identity and a previous installation upgrades after closing all tabs. Check the browser fallback in Samsung Internet.
- [ ] Retest with Play Protect on before claiming an Android package fix. Record device and browser versions.
- [ ] If browser access regresses, restore both Render deployments to the last known working commit (456acde for this change). Wait for the new worker to activate and verify account access, offline search and voting with intercepted requests.
