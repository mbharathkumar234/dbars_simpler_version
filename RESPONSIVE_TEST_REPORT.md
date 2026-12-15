# Responsive evidence

Run qa/mobile_ui.py from the repository root after building the frontend. It serves the built static files to Playwright in an Edge mobile context. Service workers and external requests are blocked. Account and recommendation detail responses are local fixtures. The preview checks run the real built-in timetable with detail requests aborted.

## Matrix

The test checks the document scroll width after resizing Find Bus, commuter home, voting, history, admin, depot, signed-out QR entry, registration and password recovery.

| Group | CSS viewports |
| --- | --- |
| Phone | 320 × 568, 360 × 800, 375 × 812, 390 × 844, 393 × 873, 412 × 915, 430 × 932 |
| Tablet | 768 × 1024, 820 × 1180, 1024 × 1366 |
| Wide | 1280 × 720, 1366 × 768, 1440 × 900, 1920 × 1080 |
| Landscape | 844 × 390 |

The same emulated browser is resized. A wide viewport does not replicate all desktop hardware or input methods.

## Targeted interactions

- Short identifiers were checked for wrapping in the search card. The 320 px fixtures also exercise extended labels, including 254-D DSP-KMBRH-KMP and 144 KRMTTMC-KPWD-VNR-VSD-KBS. Keep breaks between words only. See [extended](ui-evidence/extended.png) and [longest](ui-evidence/longest.png).
- Selected Kannada, Hindi, Telugu and English, checked document language and inspected the mobile sheet. Checked a desktop selector, Escape, theme persistence, password visibility, autocomplete arrow/Enter and clearing.
- Opened both favourite editors and cancelled them. Verified the permission-denied message. The browser did not save a commute or submit a vote.
- QR guest routing opened the sign-in and registration entry. Account data came from stubs. Staff screenshots represent layout with sparse data.

The checks detect page-level overflow and selected component issues. They cannot establish that every internal scroll region, browser, language or physical device is correct. See the [manual gates](UI_REGRESSION_CHECKLIST.md).

Final result: the matrix completed with zero recorded page-level overflow failures and no captured page errors. The production frontend build and 262 backend tests passed with one backend warning. The browser harness passed Ruff checks. Firefox and WebKit binaries were unavailable locally.
