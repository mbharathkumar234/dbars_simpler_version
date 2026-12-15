# DBARS release checks

## Installable app and depot update

The production runtime now uses Python on Alpine. The previous Debian findings below are historical. The initial Alpine Trivy scan returned zero high or critical findings. Check the current security workflow before each release. Roll back both services to ff882dd if needed. No database migration is involved.

## Prior release

The voting form offers four shortcuts and a native time input in IST. Exact minutes select a voting period locally. The API continues to receive the existing time preference. No vote or schema migration is needed.

- The production frontend built. Chromium, Firefox and WebKit checked five widths from 320 to 768 CSS pixels, preset selection, time boundaries and an intercepted vote. See qa/mobile_ui.py and ui-evidence/time-*.png.
- The backend suite passed 262 tests with Render low-memory settings. The default startup run exposed a shared async lock in the test harness. All 21 scenario tests passed separately with startup calculations enabled after isolating the test planner. Starlette reports a test client deprecation warning.
- Disposable MongoDB checks covered sign-in, recovery, session invalidation, role restrictions, both favourite directions, location rejection, duplicate voting and two distinct voters. OTP delivery was simulated.
- The dependency audits reported no known findings. Semgrep ran 27 error-level rules against 109 files with no findings. Gitleaks found no remaining historical matches after excluding two precise synthetic scrubber examples.
- Trivy flagged Debian packages. The rebuilt runtime includes patched libc6, libc-bin, libssl3t64, openssl, openssl-provider-legacy and libzstd1. The initial scan listed 11 distinct high-severity advisories without fixed versions. Continue monitoring the base image and rebuilding when patches ship. The strict container scan can remain red. Do not treat this as a security certification.
- Verify the static site headers separately in Render. The API image defaults to allowing https://dbars-bengaluru.onrender.com. Other deployments must set CORS_ORIGINS explicitly.

For rollback, redeploy the prior frontend and backend revision 8a797eb together. Keep the existing MongoDB data and secrets.
