# ReCall

**Know what you'll still remember on exam day.**

A personal knowledge retention and exam preparation workspace. Import material you have
already studied, confirm the concepts, see what may fade, and practise retrieving it.

ReCall builds on [Synapse by Ojas Patil](https://github.com/Ojas-Patil26/synapse), under its
original [MIT license](LICENSE). The inherited graph, guide, cloud ingestion, quizzes,
self-reviews and exponential memory model are credited to that foundation. The device
workspace, confirmed local ingestion, shared adaptive review engine, 3D view, time-budgeted
planning, voice workflows, command navigation, progress and offline shell are additions
in this repository. Earlier exam-prep prototypes remain available in legacy demo mode.

## Start without accounts, keys or billing

For GitHub hosting, see [GitHub Pages with a separate AI backend](docs/GITHUB_PAGES.md).

Requires **Node.js 22.12+** (Node 24 recommended), npm, and a modern browser. Linux supported.

```bash
npm run setup
npm run dev
```

Open **http://127.0.0.1:5173**. Choose **Start building your knowledge map**, then
**Continue on this device**. Pick a goal and add notes. Nothing calls AWS or an AI service.

On Upload Course, choose **Paste notes or add concepts manually instead** for the
key-free workflow. **Build my map** is the separate Gemini-powered course import.

For the sample workspace:

```bash
npm run demo
```

Choose **Explore interactive demo**. It contains four fictional courses, 16 concepts,
source notes, historical review events, a near-term examination and past-paper questions.
**Settings → Reset sample workspace** restores it. Personal material is stored separately.

`npm run setup` installs project dependencies only. It does not install OS packages,
provision infrastructure, enable billing or download model weights.

## What works

**Upload Course** offers Synapse's original Gemini concept processing: concept
selection, sub-concepts, dependencies, optional skills and cross-course linking.
See [the upload flow and reader options](docs/COURSE_INGESTION.md). It needs
`npm run dev:ai` with Gemini configured. Manual note capture remains available
separately and continues to work without API keys.

The upload interface and force-directed Knowledge Map now reuse Synapse's design
and renderer while keeping the ReCall name. See [the adaptation and navigation
fixes](docs/SYNAPSE_ADAPTATION.md). Original author Ojas Patil is credited in
[LICENSE](LICENSE) and on both pages.

| Workflow | Behavior |
| --- | --- |
| Import and confirm | Paste notes, create a concept manually, or import TXT/MD/PDF/PNG/JPG. PDF.js extracts text; optional Tesseract workers read images/scanned pages. Edit titles, descriptions and suggested relationships before saving. |
| Source provenance | Every confirmed concept retains its source, excerpt, and page where available. Edit concepts without overwriting original notes. Delete a source and its derived concepts with confirmation. |
| Knowledge map | Lazy-loaded Three.js view with rotation/zoom/pan, selection and camera reset; 2D and structured list alternatives; title/course/exam/risk filters; accessible concept selector. |
| Memory | One exponential prediction implementation in `shared/memory.ts`. Committed review evidence adapts per-concept stability. Reading notes does not establish recall. Understanding remains separate. |
| Exam intelligence | Multiple examinations with date/time, courses and syllabus; date-responsive forecasts; a successful-recall scenario based on the actual time-budgeted plan. |
| Past papers | Text/PDF/image import, TF-IDF/title/acronym matching, year and marks, correctable mappings and potential coverage gaps. Historical counts use confirmed matches only. |
| Revision plan | Explicit ranking weights, reasons, 3–90 minute time budgets, and priorities that regenerate after reviews. No invented probability of a future exam question. |
| Active recall | Typed recall, Echo voice recall, teach-back, viva, interview and source-based multiple choice. Hint/reveal use changes memory evidence. Inspect feedback before committing; duplicate review IDs are applied once. |
| Voice Studio | Gemini Live spoken conversation in English, Hindi, Kannada and Telugu, visible questions, live captions, continuous source-based question/answer conversation, category/topic selection, a final 0–100 assessment only after Stop and saved session reports in Progress. See [Voice Studio setup](docs/VOICE_STUDIO.md). |
| Voice capture | Consent-based browser recognition, editable transcripts, local draft and capture inbox, source-backed preview, confirmed saves and typed fallback. Raw audio is not retained. |
| Navigation | Collapsible desktop sidebar, mobile bottom navigation/menu, global capture dialog, Ctrl/Cmd+K command palette and a validated command registry. No always-listening microphone or arbitrary execution. |
| Progress | Actual committed assessments, time spent, review activity, course evidence, repeated difficulties and predicted-versus-observed diagnostics when enough events exist. Estimates and observations are labeled separately. |
| Memory Rescue | In-app recommendations and snooze. Optional browser digests while the application is open, with quiet hours, daily deduplication and an off switch. |
| Offline | Production PWA shell; IndexedDB sources, captures, concepts, examinations and reviews work locally. No cloud synchronization is claimed. |
| Optional providers | Server-side Gemini/local-model interfaces with validated structured output, caching, deduplication, request caps, timeout/cancellation and deterministic fallback. No automatic provider switching or paid activation. |

## Architecture

```mermaid
flowchart LR
  UI[React + TypeScript workspace] --> Store[Atomic IndexedDB adapter]
  Store --> Notes[Sources and confirmed concepts]
  Store --> History[Review evidence and examinations]
  UI --> Engine[Shared memory and intelligence modules]
  UI --> Graph[Lazy 3D / 2D / list views]
  UI --> Speech[Browser speech + typed fallback]
  UI -. explicit consent .-> AI[Optional loopback intelligence server]
  AI --> Fallback[Deterministic provider]
  AI -. configured explicitly .-> Gemini[Gemini free-tier project]
  AI -. optional .-> Local[Locally managed model]
  Cloud[Inherited cloud mode] --> Existing[AWS / MongoDB / TimescaleDB adapters]
```

The local workspace is a **single browser profile**, not multi-user authentication.
IndexedDB read/write transactions commit review history and concept state together.
Personal and sample workspaces use different document keys. Local data stays on this
device and is not encrypted against another person using the same browser profile.

See [architecture and data policies](docs/ARCHITECTURE.md), [audit and milestones](docs/IMPLEMENTATION.md),
and [the inherited cloud architecture](ARCHITECTURE.md).

## Commands

```bash
npm run dev              # ReCall device mode
npm run demo             # device mode entry, including sample workspace
npm test                 # shared model, storage, providers and inherited backend tests
npm run test:product     # real browser journeys; starts its own isolated dev server
npm run test:demo        # inherited fixture regression; isolated legacy-mode server
npm run test:offline     # production build + service-worker offline checks
npm run build            # TypeScript + production frontend
npm run preview          # serve the production build locally
npm run dev:ai           # optional intelligence server on 127.0.0.1:4050
npm run typecheck        # frontend and backend checks
```

Browser checks require Playwright Chromium. If it is not already installed:

```bash
cd frontend
npx playwright install chromium
```

This downloads a browser to the user cache. Do not use `--with-deps` without reviewing
and authorizing any OS package installation. See [verification](docs/VERIFICATION.md)
for executed results and the hardware-dependent manual checklist.

## Environment

For **Supabase database + Auth and Vercel hosting**, follow
[the setup guide](docs/SUPABASE_VERCEL.md). Set `VITE_APP_MODE=supabase`,
`VITE_SUPABASE_URL`, and `VITE_SUPABASE_PUBLISHABLE_KEY` in the frontend environment.
This mode uses the current ReCall workspace without AWS, MongoDB or Tiger Data.
It requires internet access; local mode remains the default.

**Required for device mode: none.** Optional frontend settings are in
[`frontend/.env.example`](frontend/.env.example). `VITE_APP_MODE` selects `local` (default),
`demo` (inherited fixtures), or `cloud` (inherited authenticated API).

Optional intelligence configuration is server-only, in the root `.env`:

```dotenv
AI_PROVIDER=deterministic
AI_DAILY_LIMIT=25
# Gemini is optional and requires a manually verified free-tier project with billing disabled:
GEMINI_FREE_TIER_ACK=false
GEMINI_API_KEY=
GEMINI_MODEL=
# Or a model you already installed and run locally:
LOCAL_MODEL=
LOCAL_MODEL_URL=http://127.0.0.1:11434
AI_PORT=4050
```

To use Gemini, manually check the current [pricing](https://ai.google.dev/gemini-api/docs/pricing),
[project limits](https://ai.google.dev/gemini-api/docs/rate-limits),
[supported models](https://ai.google.dev/gemini-api/docs/models) and
[data terms](https://ai.google.dev/gemini-api/terms). Models and limits change; no model
identifier is assumed by this adapter. Set `AI_PROVIDER=gemini`, a currently free model,
your server key, and `GEMINI_FREE_TIER_ACK=true` **only for a project without paid billing**.
Then explicitly opt in through Settings. Free-tier processing may be used to improve
Google's products. Quota errors fall back; they do not activate a paid service.

For a locally managed text model, use `AI_PROVIDER=local-model` and `LOCAL_MODEL`.
The adapter accepts a loopback Ollama-compatible endpoint. No models are installed or
downloaded automatically. This is an optional text-evaluation provider, not Whisper
transcription. Browser recognition and typing are the implemented transcription choices.

No `VITE_` variable may contain an API secret. No API credentials are bundled.

## Optional inherited cloud path

Device mode does not need a database. To explicitly use the existing cloud integrations,
set `VITE_APP_MODE=cloud` and configure `VITE_API_BASE_URL`, Cognito user pool/client IDs,
and the server credentials in `.env.example`. The inherited handlers use MongoDB and
TimescaleDB; migration and seed scripts are unchanged in purpose.

```bash
npm --prefix backend run migrate
npm --prefix backend run dev
```

These commands require manually configured databases/cloud services. The development
HTTP adapter is loopback-only and is **not a production authentication server**. Production
cloud authorization relies on API Gateway/Cognito. Existing Serverless deployment can
create billable resources; it is not part of the zero-cost setup and is never run automatically.

## Production and free static hosting

```bash
npm run build
npm run preview
```

Deploy `frontend/dist` to a static host with an SPA rewrite to `/index.html` and HTTPS.
The device application needs no hosted backend. Free-plan candidates and routing details
are in [deployment guidance](docs/DEPLOYMENT.md); verify the host's current usage limits
before deployment. No hosting account or cloud resource was created by this implementation.

## Limits and privacy

- The memory curve and ranking weights are transparent product assumptions, not scientific
  validation or exam-score guarantees. New concepts begin unassessed with assumed stability.
- Local phrase scoring cannot establish semantic correctness or reliably detect misconceptions.
  It flags uncertain wording and supports learner correction. Enhanced providers are optional.
- Sources are capped at 10 MB per file, five files per import, 50 PDF pages and 150,000 extracted
  characters. Image OCR needs an explicit engine/language download and can struggle with handwriting.
- A combined multi-file import retains the original filenames and page references; separate
  imports give cleaner per-document provenance. Complex question layouts may need text correction.
- Browser recognition can use an external speech service and may need internet. Voice support
  depends on the browser, accent/language engine and permission. Typed workflows remain available.
- No local Whisper service, background Web Push, WhatsApp integration, institutional accounts,
  multi-device sync, or secure hosted local-workspace authentication is claimed.
- Browser storage can be evicted. Export important sources/review data from Settings. The export
  is a portable JSON data file; automatic backup restore is not implemented.
- Syllabus text records the intended scope; it does not automatically prove full syllabus coverage.
  Paper gaps are suggestions requiring learner verification.

Read the in-app Privacy page and [demonstration guide](docs/DEMO.md).
