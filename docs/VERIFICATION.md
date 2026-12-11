# Verification and practical limits

## Baseline

Before extending the product: frontend build passed, backend typecheck passed,
134 inherited tests passed and one optional integration test was skipped.
The six-stage inherited demo browser journey passed on the original dependencies.

## Current execution record

Executed on 11 December 2026 with Node 24.21.0:

| Check | Actual result |
| --- | --- |
| Unit tests | **188 passed**, 1 optional integration test skipped; 14 test files passed |
| Frontend and backend TypeScript | Passed |
| Production build | Passed; 3D/PDF processing remain separate lazy chunks |
| Product Playwright journey | Passed: real source import, commit-only assessment, duplicate protection, exam forecast, paper matching, voice capture fallback, workspace separation, 390/768/1440 px layouts |
| Voice lifecycle checks | Passed: unavailable recognition, missing consent, denied microphone, mocked transcript correction, fake-device stream cleanup and synthesis/recognition exclusion |
| PDF/file checks | Passed: real PDF.js extraction, page provenance and invalid PDF/image signature rejection |
| Axe checks | Passed: WCAG A/AA tags on landing, seven workspace routes, command dialog and mobile dark mode; actual Three.js canvas rendered |
| Legacy fixture regression | All six stages passed after dependency upgrades |
| Production offline check | Passed: service worker, offline reload, review commit, new source confirmation, persistence and static-only cache |
| Optional intelligence HTTP smoke | Passed: actual loopback server response, disallowed-origin rejection and malformed-task validation; no external provider called |
| npm dependency audit | Frontend **0 vulnerabilities**; backend **0 vulnerabilities** |
| License | Original MIT license and copyright unchanged |

The commands do not require cloud keys. Never interpret a skipped integration test,
a fake microphone or an accessibility scanner as live cloud, physical hardware or full
manual accessibility certification.

- `npm test`: shared model, extraction, matching/planning, command safety, provider
  validation/fallback and atomic IndexedDB storage, plus inherited handler/data tests.
- `npm run test:product`: isolated Playwright journeys using real entered material,
  PDF extraction, voice capability mocks, responsive layouts and axe accessibility checks.
- `npm run test:demo`: inherited fixture flow in a separate explicit legacy-mode server.
- `npm run test:offline`: production service worker and offline local persistence.
- `npm run typecheck` and `npm run build`: frontend/backend TypeScript and bundled production.
- `npm --prefix frontend audit` and `npm --prefix backend audit`: dependency advisories.

The new unit tests cover decreasing retention, stability effects, invalid inputs, threshold
scheduling, assisted recall, bounded updates, shared forecasts, duplicate imports,
unauthorized local IDs, concurrent duplicate reviews, source preservation, sample separation,
malformed provider JSON, ungrounded extraction, unknown matching IDs, quota exhaustion,
cache/deduplication, cancellation and safe command enumeration.

Browser tests use fresh isolated contexts and do not read or delete the developer's
browser workspaces. Speech tests use deterministic recognition doubles and Chromium's
fake microphone device. They exercise actual stream cleanup and UI state, but do not
verify real-world speech-service accuracy or hardware.

## Manual hardware-dependent checklist

- Chrome/Edge on desktop and Android: microphone consent, live transcription, interrupted
  capture, screen lock/background interruption, selected language/accent, playback speed.
- Safari/iPhone: recognition availability and refusal, playback, corrected transcript,
  typed fallback, touch map selection and Add to Home Screen.
- Confirm no microphone indicator remains after Stop, End session, modal close or navigation.
- Test speech output with headphones and speakers; synthesis must stop recognition.
- Test clear scanned PDFs and handwriting with optional OCR assets available, then test
  offline behavior after a prior download. OCR quality is source- and engine-dependent.
- Screen reader and full keyboard walkthrough, 200% browser zoom and touch target comfort.
- Installed PWA reopen after browser/device restart; storage eviction varies by platform.
- Optional real Gemini/Ollama provider only after separate configuration and consent.

## Honest limitations

The curve, rubric and ranking weights are product assumptions. Keyword overlap cannot
establish semantic correctness; negations are flagged for checking, not reliably diagnosed.
Model predictions do not guarantee exam performance. Limited evidence remains uncertain.

The optional AI server and development HTTP adapter bind to loopback. They are not
public multi-user authentication services. Live AWS, MongoDB, TimescaleDB, Gemini and
Ollama integrations are not exercised by zero-key tests. No paid service was called.

Background Web Push, local Whisper transcription, cross-device sync, automatic JSON
backup restore and full semantic syllabus coverage remain optional future work.
The implemented browser reminders work while the application is open, and the typed
fallback remains available when speech, AI or downloads are unavailable.
