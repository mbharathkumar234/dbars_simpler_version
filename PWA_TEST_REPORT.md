# Android browser fallback verification

Baseline release 456acde. Run npm ci and npm run bundle in frontend after generating the timetable. From the repository root run python qa/install.py with Playwright Chromium installed. The harness intercepts account traffic.

| Check | Result |
| --- | --- |
| Production frontend build and local login and registration simulations | PASS |
| Samsung Internet user agent at widths 320, 360, 375, 390, 412, 430 and 768 | PASS. The Samsung install event was suppressed. Tests checked the Chrome intent destination, copy and permission-denied paths, shortcut guide and browser dismissal. |
| Browser prompt on user click, dismissal cooldown and offline launch | PASS |
| Draft during delayed session verification, expired session redirect and cache checks | PASS |
| Isolated backend blocking, scenario and vote suite | PASS. 62 tests, one warning. |
| Physical Galaxy F16 handoff, shortcut creation, installation and target API inspection | BLOCKED. Physical phone and package evidence required. |
| Android 10 through 17 device matrix, device reboot, overnight and 15-minute cold launch | UNTESTED in this release |
| Real OAuth, OTP delivery, phone GPS and production vote writes | UNTESTED in this release |

The first live check found a binary content type on the legacy manifest. Check /manifest.json for application/json and compare its contents with /manifest.webmanifest on every release.

Browser emulation exercises the website code. It cannot reproduce Play Protect package validation. CI and deployment status are tracked against the release commit.
