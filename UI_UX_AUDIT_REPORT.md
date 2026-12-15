# DBARS UI review · 15 December 2026

Candidate branch codex/ui-ux-hardening, based on 2e1b055. Render reported 8a797eb on both services at review time. Changes are local. Production data and the deployment branch were excluded from this review.

| Priority | Surface and observed problem | Adjustment and evidence |
| --- | --- | --- |
| P1 | Find Bus split 25-A and the clear icon covered a long stop name | Intrinsic badges and dedicated padding. At 390 px the badge changed from 65 × 76 to 76 × 42 px. [Before](ui-evidence/before.png) · [After](ui-evidence/after.png) |
| P1 | A saved theme could disagree with first paint. First tap could appear ineffective | Set the root class before paint, initialize from that class and avoid broad transitions. [Dark view](ui-evidence/dark.png) |
| P1 | Voting was a detached action. A location denial also repeated distance guidance and a toast | Provide purpose, radius and button together. Show one inline alert and an actionable retry. [Voting](ui-evidence/vote.png) |
| P1 | Long route descriptions and interchange badges pushed stops down the page | Render a compact journey and collapsible details. Preserve chain and stop fields. [Service label](ui-evidence/extended.png) · [Transfer preview](ui-evidence/transfer.png) |
| P2 | Horizontal language controls, limited keyboard cues and duplicate navigation | Vertical selector with native dialogs, explicit focus and selection. [Selector](ui-evidence/languages.png) · [Kannada](ui-evidence/kannada.png) |
| P2 | Account form visibility and labels | Shared password control, linked labels, preserved authentication state. [Login](ui-evidence/guest-vote.png) · [Register](ui-evidence/guest-register.png) |
| P2 | Staff controls competed with headings | Wrap small-screen actions and tabs. Restrict table scrolling to the table region. [Admin](ui-evidence/admin.png) · [Depot](ui-evidence/depot.png) |
| P2 | Favourite commute slots needed clearer separation | Separate the two directions and retain one departure field per editor. [Dashboard](ui-evidence/dashboard.png) |

The route calculation, provider configuration, permissions, account and database code are unchanged by the UI commit. The screenshots are synthetic UI examples. They do not verify transit facts or indicate real commuter activity.

## Scope still open

Real device and keyboard testing, populated operational dashboards, Google and Brevo journeys, map tiles, PDF viewing, screen-reader testing and a complete WCAG contrast review remain release checks. Some operational, support, reset and diagnostic text remains in English. No full accessibility or localization certification is claimed.
