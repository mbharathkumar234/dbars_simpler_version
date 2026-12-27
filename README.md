# DBARS

**Demand Based Bus Allocation & Routing System**

A production-style full-stack web app that predicts the best BMTC bus number from a commuter's current stop and destination bus stop, and turns commuter votes into demand-driven bus allocation for depot managers. The project trains from `dataset/routes_cleaned.csv`, exposes FastAPI prediction endpoints, and ships a polished React + TypeScript dashboard.

## UI review candidate

This local branch builds on the security candidate. It retains the QR /vote entry, /predict public timetable and existing API contracts. See the [UI review](UI_UX_AUDIT_REPORT.md), [design guide](DESIGN_SYSTEM.md), [viewport matrix](RESPONSIVE_TEST_REPORT.md), [measurements](FRONTEND_PERFORMANCE_REPORT.md) and [release checklist](UI_REGRESSION_CHECKLIST.md).

```mermaid
flowchart LR
    QR["/vote"] --> Account["Sign in or register"]
    Account --> Vote["Verify boarding stop and vote"]
    Search["/predict"] --> Preview["Local timetable preview"]
    Preview --> Journey["Journey card and bus badges"]
    Journey --> Vote
    Home["Commuter home"] --> Favourites["Daily commute editors"]
    Home --> History["My votes"]
    Shared["Theme and language"] --> Navigation["Shared navigation"]
```

## Security and release gates

This branch is a review candidate based on the deployed 8a797eb release. Open [the audit report](SECURITY_AUDIT_REPORT.md), [threat model](THREAT-MODEL.md), [security policy](SECURITY.md) and [production checklist](DEPLOYMENT_SECURITY.md) before rollout.

```mermaid
flowchart LR
    Scan[QR /vote] --> UI[Render Static Site]
    Guest[Guest /predict] --> UI
    UI --> Catalogue[Public browser catalogue]
    UI -->|HTTPS and explicit bearer token for protected routes| API[Render FastAPI /dbars-api]
    API --> Limits[Size limits and request quotas]
    Limits --> Identity[Token, account status, role and version]
    Identity --> Features[Votes, favourites and staff operations]
    Identity --> DB[(MongoDB Atlas)]
    Features --> DB
    Limits --> Recovery[Registration and password reset]
    Recovery --> Mail[Brevo]
    Recovery --> DB
    Limits --> Google[Google Identity verification]
```

Use /vote for public QR material. Recovery starts with Forgot password on the login page. Google-only users continue with Google. API tests use synthetic accounts. Run `python -m pytest tests` from backend against an isolated environment and `npm ci && npm run build` from frontend. Never use a production MongoDB connection for tests.

## Commuter navigation

| Tab | URL | Behaviour |
| --- | --- | --- |
| Home | /dashboard | Saved commute, recent votes and nearby metro |
| Find Bus | /predict | Immediate timetable preview followed by ranked results, route stops and map |
| Vote for Route | /vote | Detect the boarding stop and recheck location on submission |
| My Votes | /requests | Show up to 100 recent personal votes, route links and allocation checks without requesting GPS |

The same four links appear in the desktop header and in a fixed bottom bar at widths up to 1140 px. Staff navigation is separate.

Open **Other options** to compare additional buses. **Nearby Metro** loads on expansion. The search API retains its route comparisons for other clients. The commuter page hides confidence percentages and redundant comparison tabs.

Save up to two independent commutes with From, To and departure time in IST. Each save requires a fresh GPS fix within 50 metres of the selected boarding stop including reported uncertainty. Only the stops and time are saved. The second trip suggests the reverse direction. New trips match votes within 30 minutes either side of departure. Legacy windows remain until edited. Saving does not vote. My Votes shows distinct commuters with accepted, unflagged votes across all recorded dates for each direction.

## Admin activity

Open Admin → User Activity. Sync Data refreshes the snapshot. Counts use distinct accounts. Daily activity includes visible app sessions, sign-ins, searches and accepted votes in IST. Online estimates activity in the past five minutes. A visible page checks in about every two minutes. Returning commuters are active on multiple days within the period.

Conversion counts each signed-in commuter once if they cast an accepted vote after searching on the same IST day. Destinations need not match. Old accepted votes are included, but historical searches and logins cannot be reconstructed. Compare periods after rollout for pilot reporting.

Activity records use the existing 90-day usage_events expiry and contain no routes, coordinates, IP addresses or passwords. Users shows cumulative sign-ins and latest login since rollout. Session refreshes are excluded.

## Architecture

```mermaid
flowchart TD
  Login[Verified password or Google] --> Session[DBARS session]
  Session --> Nav[Commuter navigation]
  Nav --> Home[Home and favourite commute]
  Nav --> Search[Find Bus]
  Search --> Local[On-device timetable preview]
  Search --> API[FastAPI route prediction]
  Search --> Metro[On-demand metro lookup]
  Nav --> Request[Vote for Route]
  Request --> GPS[Boarding stop and 50 m GPS check]
  GPS --> Votes[Vote validation and repeat checks]
  Votes --> DB[(MongoDB)]
  DB --> Accepted[Accepted demand for depot managers]
  Nav --> History[My Votes]
  History --> Personal[Authenticated votes/my and allocation queries]
  Personal --> DB
```

Render serves the frontend and FastAPI under one origin. Configure GOOGLE_CLIENT_ID for Google and BREVO_SENDER_EMAIL plus BREVO_API_KEY for email codes in the server environment. Keep secrets out of the frontend and repository. Commuter registration sends a five-minute email code through /auth/commuter/send. POST /auth/register consumes the code and returns a session. Existing commuters verify once with their current password. Login supports Google and verified passwords. Staff password access is unchanged. The voting radius includes reported GPS uncertainty.


```
frontend/              React, TypeScript, Tailwind, Framer Motion UI
backend/               FastAPI app, validation, rate limiting, ML services
backend/app/ml/        CSV preprocessing, TF-IDF index, hybrid route ranker
dataset/routes_cleaned.csv     BMTC route-direction training catalogue
deployment/            Render config, Nginx config
docker-compose.yml     Backend, frontend, and MongoDB (for account/voting/admin features)
```

The backend trains on startup and stores model metrics in `backend/artifacts/metrics.json`. The browser searches the generated stop catalogue locally. The API supplies detailed journeys, requests and metrics.

## ML Strategy

The dataset is an ordered route catalogue, not a user-query label table. A pure classifier would learn route IDs from synthetic text but would not reliably answer whether a bus moves from stop A toward stop B. The selected model is therefore a hybrid recommender:

1. Clean and normalize bus stop names, route names, mojibake arrows, aliases such as `Majestic -> Kempegowda Bus Station`, and duplicate route rows.
2. Build an inverted stop index for fast candidate retrieval.
3. Train an ordered stop-pair index for every reachable stop-to-stop pair on every BMTC route.
4. Rank candidate buses using ordered stop-path matching, destination similarity, TF-IDF route text similarity, fuzzy matching, trip frequency, and distance efficiency.
5. Estimate route distance from `dataset/stops_cleaned.csv` coordinates for a free default distance signal.
6. Optionally enrich top predictions with Google Maps road distance and duration, cached locally to control API usage.
7. Benchmark `TFIDFCosine`, `OrderedStopFuzzy`, `DistanceAwareRouteRanker`, and `LiveTransferSearch` on identical sample sets using **relevance-set scoring**: a prediction is correct if the returned bus genuinely serves the queried stop pair in order, not only if it matches the exact route the sample was drawn from. The old single-label metric is retained as `exact_route_match` for comparison.
8. Report **lenient top-1/top-3/top-5 accuracy** (relevance-set), honest precision@k (`|returned ∩ valid| / min(k, |valid|)`), rank-quality metrics (`best_option_rate`, `mean_percentile_rank`, `within_2_stops_rate`, `ndcg@5`), and cross-validation metrics. The headline metric is **`rank_quality`** (`best_option_rate` 0.72), because it is the only metric here the system can actually fail. The relevance-set score is reported as **coverage, not accuracy**: it asks whether the search returned a route serving the pair, but the relevance set is derived from `stop_pair_to_segments` — the same index the search uses to generate candidates — so a score near 1.0 is close to tautological. It confirms the search never fails to find a valid route; it does not show the route is good.

## API Endpoints

```
GET  /health
POST /predict
POST /train
GET  /routes
GET  /metrics
GET  /autocomplete
GET  /tracking/buses
```

### Open data (GTFS)

```
GET  /gtfs/static.zip                 full GTFS feed, built from the dataset
GET  /gtfs/feed-info                  what it contains, assumed, and excluded
POST /gtfs/rebuild                    admin
GET  /gtfs-rt/service-alerts.pb       GTFS-realtime alerts (real data)
GET  /gtfs-rt/vehicle-positions.pb    503 unless a live vehicle feed is active
```

The static feed is ~1.46M `stop_times` rows over 47k trips, built in ~11s. Trip
departure times are BMTC's published timetable; every later stop time is
interpolated and flagged `timepoint=0`. Depot pull-out schedules and outstation
coach services are excluded — see the README inside the zip.

### Vehicle location (AVL)

```
GET  /tracking/source                 which feed is running, and whether it is live
GET  /tracking/buses                  positions, with is_live on every payload
GET  /tracking/bus/{number}           positions + schedule adherence
GET  /tracking/eta                    along-route ETA with a confidence band
POST /avl/ingest                      pushed positions (X-AVL-Key)
```

`TRACKING_FEED` selects the adapter: `simulated` (default), `gtfs_rt`,
`http_json`, or `push`. Only a live adapter unlocks the GTFS-realtime vehicle
feed.

### Depot operations

```
GET  /depot/blocking-plan             minimum fleet and dead kilometres
POST /depot/blocking-scenario         what a timetable change costs in buses
GET  /depot/crew-plan                 daily duties needed to staff those blocks
POST /depot/crew-scenario             what a crew-agreement change costs in duties
GET  /admin/audit                     who did what, when
```

Example:

```bash
curl -X POST http://localhost:8000/predict \
  -H "Content-Type: application/json" \
  -d "{\"current_stop\":\"Silk Board\",\"destination\":\"Marathahalli\",\"limit\":5}"
```

## Quick Start: Interview Demo Routine (3-Minute Setup)

Follow this exact sequence before starting your demo to ensure all services and database connections are ready:

### 1. Start MongoDB (via Docker Desktop)
> **Prerequisite:** Open **Docker Desktop** from your Windows Start Menu and ensure the engine status is green.

From the project root (`dbars/`):
```powershell
docker compose up -d mongo
```
*(Verify it prints `Container dbars-mongo-1 Started`)*

### 2. Seed Database & Accounts (Run once or after resetting Mongo)
```powershell
cd backend
.venv\Scripts\activate
python -m app.db.seed
```
*Creates the admin/depot demo users and indexes. Runs silently with code 0 on success.*

### 3. Start Backend & Frontend

You can start both simultaneously using the root helper script:
```powershell
.\start_all.ps1
```

Or run them in two separate PowerShell terminals:

- **Terminal 1 (Backend API):**
  ```powershell
  cd backend
  .venv\Scripts\activate
  python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
  ```
  *Live at: http://localhost:8000 (Swagger docs: http://localhost:8000/docs)*

- **Terminal 2 (Frontend UI):**
  ```powershell
  cd frontend
  npm run dev
  ```
  *Live at: http://localhost:5173*

---

### Local accounts

Use a dedicated development database. Create commuter accounts using registration or Google. For local staff bootstrap only, supply unique private credentials and disable seeding immediately afterwards. Never share staff passwords in documentation or screenshots.

## Detailed Local Setup

### 1. Backend Setup

- **Python Version:** Python 3.11 or 3.12 is recommended (Python 3.14 lacks prebuilt wheels for FAISS and C-extensions).
- Run commands from `backend/`:

```powershell
cd backend

# Create virtual environment
py -3.11 -m venv .venv

# Activate environment on Windows
.venv\Scripts\activate

# Upgrade pip & install backend dependencies
# Note: Always use 'python -m pip' on Windows to avoid application execution alias blocks
python -m pip install -r requirements.txt
```

### 2. Database (MongoDB) Details

- **Standalone vs Database-backed features:**
  - **Core Bus Route Prediction (`BMTCBusPredictor`):** Works 100% standalone and in-memory from `dataset/routes_cleaned.csv`. It requires no database at all.
  - **Accounts, Login, Voting, and Depot/Admin:** Require MongoDB running on `mongodb://localhost:27017`.
- **Important Startup Order:** Always start MongoDB **before** launching `uvicorn`. If the backend starts while MongoDB is offline, it activates circuit-breaker fallback mode (503 for auth). If this happens, start MongoDB and restart `uvicorn`.

To start MongoDB with Docker:
```powershell
# In project root:
docker compose up -d mongo
```

To seed the initial database (admin/depot accounts, collections, and indexes):
```powershell
cd backend
.venv\Scripts\activate
python -m app.db.seed
```

### 3. Frontend Setup

```powershell
cd frontend
npm install
npm run dev
```
Open **http://localhost:5173** in your browser.

---

## Model Training & Index Pre-building

### Route Prediction ML Training
The backend automatically initializes and trains the hybrid ranker model in memory upon startup. If you want to run the standalone benchmark training script to regenerate `backend/artifacts/metrics.json`:

```powershell
cd backend
.venv\Scripts\activate
python train.py
```


The project includes unit and integration tests covering the ML models, scheduling algorithms, and GTFS feed generator:

```powershell
cd backend
.venv\Scripts\activate

# Use 'python -m pytest' to ensure the virtual environment's pytest is used
python -m pytest tests
```
> **Note:** The full test suite takes approximately **5 to 8 minutes** to run completely because it tests local vector embeddings, ML rankers, and scenario models.

### Fast Syntax & Compilation Check
To quickly verify all backend Python files are valid without waiting for tests:
```powershell
cd backend
.venv\Scripts\activate
python -m compileall app
```

### Frontend Build Test
To verify TypeScript types and production frontend bundling:
```powershell
cd frontend
npm run build
```

---

## Common Troubleshooting & FAQ (Interview Prep)

#### 1. "Failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine"
- **Cause:** Docker Desktop is closed.
- **Fix:** Launch **Docker Desktop** from the Windows Start menu, wait until its engine finishes starting (icon turns steady green in the system tray), then re-run `docker compose up -d mongo`.

#### 2. Red toast: "This feature requires a database connection, which is currently unavailable..."
- **Cause:** You tried to log in or register while MongoDB was not running, or `uvicorn` was started before MongoDB was ready.
- **Fix:**
  1. Verify MongoDB is running: `docker compose up -d mongo`
  2. Seed data if not already done: `python -m app.db.seed` (from `backend/` with `.venv` active)
  3. Restart the `uvicorn` backend terminal so it establishes a fresh database connection.

#### 3. `ModuleNotFoundError: No module named 'app'` when seeding
- **Cause:** The command was executed from the root directory `dbars` instead of the `backend/` folder.
- **Fix:**
  ```powershell
  cd backend
  .venv\Scripts\activate
  python -m app.db.seed
  ```

#### 4. Backend port 8000 already in use / zombie python processes
- If you restarted uvicorn and get `[WinError 10048] address already in use`, close existing python workers in PowerShell:
  ```powershell
  Get-Process python -ErrorAction SilentlyContinue | Stop-Process -Force
  ```
  Then restart `uvicorn`.

---

## Docker Compose for local development

To run the entire system (Frontend, Backend, and MongoDB) inside Docker containers:

```bash
docker compose up --build
```

- Frontend: http://localhost:8080
- Backend: http://localhost:8000
- MongoDB: localhost:27017

---

## Deployment & Environment Variables

The project is structured to deploy on platforms like Render, Railway, AWS, or GCP:
- Frontend on Vercel: set `VITE_API_URL` to your backend domain.
- Backend on Render: see `deployment/render.yaml`.

Key environment configuration:
```
DATASET_PATH=/app/dataset/routes_cleaned.csv
STOP_COORDINATES_PATH=/app/dataset/stops_cleaned.csv
METRO_DATASET_PATH=/app/dataset/bengaluru_metro_network.csv
ARTIFACT_DIR=/app/artifacts
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173,https://localhost
RATE_LIMIT_PER_MINUTE=120
MONGO_URI=mongodb://mongo:27017
# Supply JWT_SECRET_KEY through your secret store
```
## Public bus search

[Find Bus](https://dbars-bengaluru.onrender.com/predict) runs on Render Static. Build from the repository root with `cd frontend && npm ci --no-audit --no-fund && VITE_API_URL=https://dbars-commuter.onrender.com/dbars-api npm run build`. Publish `frontend/dist` and rewrite `/*` to `/index.html`. Keep the original service for API calls and existing links. Both sites use the same accounts, with separate browser sessions.

Sign In and Register both link to Find Bus. The Render static build reads only the public Google web client ID from the DBARS options response so Google can load alongside the API. If discovery fails, the app uses runtime settings. Rebuild the static site after rotating the client ID. The backend still verifies all sign-ins.

Guests can search the bundled stop catalogue and timetable while the API wakes. The service worker caches public search assets and an offline shell. Full route details, login, favourites and votes require a connection. A guest choosing Vote for Route returns to voting after authentication with the destination prefilled. GPS still determines the boarding stop. If the frontend hostname changes, update API CORS and Google JavaScript origins together.

### Free backend startup

The Docker build exports validated timetable rows to JSON Lines alongside the phone catalogue. The API loads those rows and checks MongoDB indexes concurrently before serving requests. Local development still reads CSV. TF-IDF fitting is only required for offline evaluation. The free host can still sleep. The frontend shares a pending sign-in options request and keeps private requests out of the service worker cache.

## Installing DBARS

Open the HTTPS site and sign in or finish registration. Choose Install app if offered, or use the browser menu. On iPhone and iPad, open Safari, tap Share, Add to Home Screen, then Add. Dismissing the guide pauses it for a week on this browser. Installation is optional.

Let the public timetable finish caching before going offline. Launching the app offline provides a link to Find Bus. Account requests, depot data and votes require connectivity. The service worker never queues votes or caches API responses.

## Depot performance and release checks

The Render Docker build creates the blocking plan and one JSON file per depot from the same timetable as the route search. The files include baseline metrics, routes, geometry and terminal neighbours. Each scenario recomputes only the changed depot. Rebuild the image when changing the timetable or calculation parameters. Leave DBARS_PLAN_DIR unset for local development or custom runtime datasets.

Run the production frontend build, then run `python qa/install.py` from the repository root with Playwright Chromium installed. This uses synthetic accounts. The backend scenario tests compare the snapshot with a fresh calculation. The production image uses a separate Alpine build stage so compilers stay out of the runtime.

## Android installation

Open [DBARS](https://dbars-bengaluru.onrender.com/vote) in a browser. Installation is optional. In Samsung Internet, open the DBARS menu and choose **Install or add a shortcut**. Use **Open in Chrome** for PWA installation or expand **Add a Samsung Internet shortcut** for a browser link. If Android blocks a package, cancel the installation and keep Play Protect on. See [Android compatibility](ANDROID_COMPATIBILITY.md) and the [PWA test report](PWA_TEST_REPORT.md).

### Voice search

In Find Bus, tap the microphone in each field, speak one stop, and confirm a suggestion. Both microphones follow the app language unless you choose English or Kannada for this session. Browser recognition may use the browser vendor's online service. Find Bus previews partial speech results as they arrive. Tap the intended stop or use Finish speaking to request the final transcript. If browser recognition fails, focus the dictation field and use your phone keyboard microphone. Neither path downloads DBARS speech models. Recognition speed and language availability depend on your device and network.

**Use on-device speech** records up to eight seconds. Find Bus uses [pinned ONNX models](https://huggingface.co/remiai3/STT_MODELS_FOR_APP/tree/667748c1d78e6d9265e8c4cba804095842e99047) for English (NeMo FastConformer, about 72 MB) and Kannada (IndicConformer, about 79 MB). The static build packs weights in 128-value groups (4-bit matrix weights and 8-bit floating-point approximations). It downloads the pinned originals during npm run build, validates SHA-256 digests and emits versioned files under dist/speech-v1. Set SPEECH_SOURCE to an existing folder with the four pinned files for offline builds. The Docker and development builds continue to use the original sizes. Use Wi-Fi for the first download including a shared runtime of up to 15 MB. See [model credits and licenses](frontend/public/speech-credits.txt). The browser may cache each selected model. Whisper Tiny (about 70 MB) remains available as a smaller download and handles other languages and Vote for Route. Audio stays in memory for on-device processing. The worker exits on cancellation or after two idle minutes. No API key is required. Vote for Route still requires a separate submission and location verification.
