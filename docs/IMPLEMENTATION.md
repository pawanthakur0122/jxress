# Product implementation audit and plan

## Baseline (11 December 2026)

Inspected the React frontend, all Lambda handler/data/provider modules, contract documentation,
environment examples, deployment and migration scripts, original LICENSE, and upstream README.
The reference deployment could not be retrieved; no claim is based on its current behavior.

- React 18/Vite/TypeScript, a **2D** force graph (not Three.js), Cognito auth.
- Cloud pipeline: Lambda/S3/Textract/Gemini/MongoDB/TimescaleDB/Supermemory.
- Existing MIT copyright remains unchanged.
- Inherited: graph, guide, quiz, self-review, cloud extraction, exponential memory model.
- Earlier project additions: browser exam-date forecast, keyword paper matching and teach-back.
- Demo upload does not extract supplied material; quiz responses are fixtures.
- Missing: real zero-key ingestion, persistent review evidence in local mode, voice, 3D, offline shell,
  source confirmation, time budgets, onboarding, progress, device workspace separation.
- The development HTTP adapter decodes JWTs without verification and MUST remain loopback-only.
  Cloud authorization is performed by API Gateway, not that development adapter.

Executed baseline: frontend production build; backend typecheck; backend tests (134 pass, 1 skipped);
legacy demo Playwright flow (all 6 stages pass). Existing Vite large-chunk warning recorded.
No actual environment secrets were printed or used. No cloud resources provisioned.

## Milestones

1. Central pure memory/assessment/matching/planning modules, typed local entities, atomic IndexedDB
   persistence, honest device workspace entry, separate sample workspace.
2. Confirmed text/PDF/image ingestion, editable concepts, provenance, accessible graph modes.
3. Persisted examinations, correctable paper matches, explainable budgeted revision plans.
4. Committed typed/voice assessment with hints, review evidence and duplicate protection.
5. Speech lifecycle and command registry, global capture, voice/viva/interview review modes.
6. Dashboard, measured progress, in-app rescue, notification preferences, sidebar/mobile navigation.
7. Offline application shell/drafts, optional bounded server providers, documentation and verification.

Each milestone reuses existing contracts/components where practical. The inherited cloud API remains
available explicitly; the new local product must not silently send notes to cloud services.

## Implemented milestone outcomes

- Foundation: independent device/demo storage, optional preserved cloud mode, maintained
  MIT attribution, dependency advisory fixes and shared design/navigation.
- Core knowledge: real confirmed text/PDF/OCR pipeline, editable concepts, provenance,
  atomic review evidence, one exponential model, 3D/2D/list maps and accessible selection.
- Exam intelligence: persisted examinations, date-responsive forecasts, correctable paper
  matches/gaps, explainable time budgets and a modeled scenario using the actual plan.
- Active recall: typed/voice/teach-back/viva/interview/source-based quiz paths, transparent
  local scoring, hint/reveal evidence and an explicit idempotent commit.
- Voice: consent, typed fallback, transcript correction, real amplitude, cleanup and a
  validated global command registry; optional external models remain off by default.
- Daily usability: review queue, postpone/restore, measured progress, in-app rescue and
  optional open-app browser notification digests with quiet hours and deduplication.
- Product polish: responsive sidebar/bottom navigation, restrained light/dark themes,
  command palette, source deletion/export, production offline shell and clear privacy copy.
- Verification: see VERIFICATION.md for executed results. Real speech hardware, live cloud
  services, local Whisper, background Web Push and cross-device sync are not claimed tested
  or implemented beyond the explicitly documented capabilities.
