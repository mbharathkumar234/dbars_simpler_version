# DBARS trust boundaries

The public Render Static Site serves a React/Vite application. Find Bus reads public catalogue files locally. The separate Render web service mounts FastAPI at /dbars-api and can also serve the SPA. Both origins require independent header configuration. The backend connects to MongoDB Atlas. Google supplies identity assertions, Brevo delivers codes and optional Google Directions uses a server key. Fleet and SMS integrations have independent credentials. No Cloudflare proxy or Worker is assumed.

| Principal and asset | Boundary and required control | Residual concern |
| --- | --- | --- |
| Anonymous visitor and login availability | Limit payloads and requests, keep registration and recovery proofs separate, verify Google audience and account status | Shared proxies, distributed requests, account timing differences and mail quota exhaustion |
| Commuter and private trip data | Derive identity from verified bearer tokens, restrict writes to the account, limit contact fields and remove secrets from errors | Browser token theft, share-link forwarding and GPS misrepresentation |
| Voter and demand totals | Enforce backend distance checks, repeat rules and unique account counting | Browser GPS is a claim. Multiple accounts and concurrent writes need separate fraud monitoring |
| Depot manager and administrator | Compare token role and session version with the stored account. Authorize staff operations per endpoint. Log administrative changes | Staff recovery relies on email ownership. Require managed mailboxes and review role changes |
| Webhooks and location feeds | Validate provider signatures or shared keys and restrict feed configuration | Rotate keys and enforce outbound network policy. URL validation alone cannot guarantee destination trust |
| CI, maintainers and hosting | Read-only workflow permissions, reviewed changes, secret isolation, non-root API and restricted image contents | Build dependencies, mutable tags, untrusted changes and administrator access |
| Database operator and backups | TLS, restricted network access and database-scoped credentials, expiry indexes and restore drills | Atlas network rules, operational audit access and data deletion need owner verification |

A browser origin is never proof of authorization. The SPA attaches Authorization explicitly. Cookies are not the authentication mechanism. A cookie migration requires a fresh CSRF design including origin checks, SameSite settings and anti-CSRF tokens. MongoDB queries use structured filters. Keep operator keys server-owned and escape literal search. There is no SQL service in this release.

Review the model on changes to roles, proxies, OAuth clients, location retention, sharing, storage or deployment topology.
