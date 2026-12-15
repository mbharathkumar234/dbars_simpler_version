# Frontend measurements · 15 December 2026

Local production builds, simulated mobile view, no external network and no production accounts. These measurements cover interaction to the second animation frame. Assertions checked results immediately afterwards. They are individual lab observations and exclude navigation, catalogue download, server warm-up, geolocation and provider latency.

| Interaction | Earlier local bundle | UI candidate |
| --- | --- | --- |
| First theme click, Chromium, system light | 30.5 ms, still light | 18.6 ms, changed to dark |
| Search suggestions for Kempe | 22.7 ms for 10 items | 27.3 ms for 10 items |
| First theme click in final Edge matrix | No matched baseline | 32.1 ms |
| Language panel in final Edge matrix | No matched baseline | 43.8 ms |

The measurable theme improvement is that the first tap takes effect. The small difference in suggestion latency is inconclusive. No percentage speedup is inferred.

## First timetable preview

Each case used a fresh browser context at 360 × 800. The page was loaded before the click. The app used the generated local catalogue with detail requests blocked. Shown service information remains a preview.

| Origin | Destination | Result | ms |
| --- | --- | --- | ---: |
| Kempegowda Bus Station | BTM Layout Water Tank | Direct | 27 |
| Chikkabanavara Railway Station | Manjunathanagara Metro Station | One transfer | 25 |
| Sapthagiri College | Brundavana Peenya | Direct | 28 |
| Brundavana Peenya | Sapthagiri College | Direct | 21 |
| Kempegowda Bus Station | Electronic City | Direct | 22 |
| Silk Board | Marathahalli | One transfer | 27 |

These checks do not validate the optimality of the timetable or final network responses. Field LCP, INP and CLS, calibrated slow-device runs, warm-cache comparisons and production backend timings remain unmeasured.
