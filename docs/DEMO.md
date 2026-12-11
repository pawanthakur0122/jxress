# ReCall demonstration

Run `npm run demo`, choose **Explore interactive demo**. No keys or database are needed.
Settings identifies this as a fictional sample workspace and provides an explicit reset.

## 90-second script

- **0–12 seconds:** Home: explain “estimated memory” versus observed review evidence.
  Pick five minutes to show the time budget. Samples include DBMS, Networks, OS and Backend.
- **12–28:** Open Knowledge map. Rotate the 3D view, then select an idea through List or the
  accessible selector. Show source notes, understanding, review history count and next review.
- **28–45:** Open Exam prep. Adjust the database examination date. Show how the forecast
  responds, why today's plan selects a concept, and the assumptions in its revision scenario.
- **45–60:** Paste or choose the sample paper, match questions, confirm the mappings. Show
  an unmatched question as a possible coverage gap, not a claim that a question will appear.
- **60–77:** Start Teach back for a vulnerable concept. Type or speak an explanation, inspect
  missing ideas, correct an approximate result if appropriate, then Save review and continue.
  Show the updated map or Progress. No state changed before that commit.
- **77–90:** Open the global microphone/capture action. Paste “# Redis TTL” and a short source
  explanation if speech is unavailable. Preview and confirm a concept. Use Ctrl/Cmd+K and
  “I have five minutes” to close with a practical next action.

## Technical walkthrough

1. `shared/memory.ts`: exact exponential estimate, bounded adaptive update, review threshold.
2. `local/store.ts`: read/write transaction, source confirmation, idempotent review IDs.
3. `shared/intelligence.ts`: source extraction, approximate rubric coverage, TF-IDF question
   matching and explainable time-budgeted planning.
4. `features/KnowledgeMap.tsx`: lazy Three.js, 2D and accessible list alternatives.
5. `voice/speech.ts`: recognition/synthesis exclusion, stream teardown and typed fallback.
6. `backend/product/providers.ts`: structured interfaces, consent, grounding, caps, cache,
   quota circuit breaker and fallback; no paid provider or automatic model download.
7. Production `sw.js`: static shell only; local data persists in IndexedDB while offline.
8. Show actual verification results and the remaining limitations. Credit the original
   Synapse foundation and distinguish inherited functionality from these additions.

## Voice contingency

Real voice recognition depends on browser permission and its speech service. Always keep
the typed transcript field available. Do not present mocked speech test results as a real
hardware demonstration. Never claim an approximate keyword assessment establishes semantic
correctness. No fake waveform is displayed; the analyser uses actual microphone amplitude.
