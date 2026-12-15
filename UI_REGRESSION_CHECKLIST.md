# UI release checklist

## Repeat locally

1. Use an isolated checkout with the frontend lockfile. From frontend run npm ci and npm run build. From the repository root run python qa/mobile_ui.py with Playwright and Edge available. The browser test intercepts requests, serves frontend/dist and uses synthetic account fixtures. Keep external traffic blocked.
2. Run python -m pytest tests from backend with a disposable database, development secrets, seeding off and test route data. Do not point this at production.
3. Inspect ui-evidence at actual size. Confirm a complete 25-A, a separate clear button, first-tap theme changes, language dismissal, visible focus and a single highlighted vote action.

## Before release

- [ ] Independently approve the security parent and its [deployment gates](DEPLOYMENT_SECURITY.md).
- [ ] Test the QR link, Google popup, registration OTP, reset OTP, login redirects and sign-out using staging credentials.
- [ ] Test both commute directions, distance boundaries and repeat votes with synthetic users in staging. Compare counts in the commuter history and both staff dashboards.
- [ ] Check populated charts, filters, real routing details, full-screen maps, Metro PDF, service worker update and offline fallback. Test 200% zoom, physical Android and iOS, Firefox and WebKit.
- [ ] Complete a keyboard and screen-reader pass and native-language review. Record field performance separately from the local timings.
- [ ] Approve the exact branch diff before merging. Publish only the tested static build with the existing API origin. Verify /vote and /predict in a clean session and with a previously cached shell.

If visual regressions appear, restore the prior static deployment and verify cache refresh. Keep the backend and database in place. Follow the separate compatible rollback plan for any security release.
