# ReCall architecture and data policies

## Modes and inherited functionality

`frontend/src/config.ts` selects a device, legacy fixture, or cloud adapter. Device mode
is the default and does not instantiate Cognito or contact cloud storage. Cognito and
the heavy graph/processing libraries load on demand. The inherited cloud handlers,
MongoDB/TimescaleDB services, authorization checks, migrations and MIT license remain.
The original graph, quiz and cloud pipeline must not be attributed as new ReCall inventions.

Device mode has its own real persistence and actual source processing. Legacy fixtures
remain explicitly labeled simulated demonstrations for regression coverage only.

## Data and integrity

`local/types.ts` extends the inherited graph contracts with source-backed descriptions,
key ideas, initial retention, review evidence, examinations and paper mappings. Sources,
concepts, reviews, captures and preferences live in a version-1 IndexedDB document per
workspace. Initialization is idempotent. Read/write transactions serialize mutations and
atomically apply each review ID once with its concept update. Reusing an ID for another
concept is rejected. Failed mutations abort the transaction, preserving prior progress.

Personal workspace IDs and the fictional `sample` workspace are separate. Local IDs are
storage namespaces, not an authorization boundary against the owner of the browser profile.
There is no password-based or remotely secure authentication claim for device mode.
Cloud mode continues to require the verified Cognito principal and scoped database queries.

Original sources are immutable until explicit deletion. Concepts can be edited; this does
not improve recall or confidence. Source and concept deletion remove dependent review
history and detach paper mappings. Entire workspace deletion requires typing DELETE.
Leaving a workspace clears its session while preserving intentionally saved local notes.

## Source processing

TXT/MD decode locally. PDF.js uses its worker to extract page text. Scanned pages can be
rendered and passed to the Tesseract worker after the learner allows the optional OCR
engine/language download. File size, type signatures, page/character limits and readable
text are checked. Abort signals cancel reading/OCR where supported. No document is sent
to an OCR cloud service. Handwriting recognition is approximate and needs review.

The deterministic extractor copies headings and source definitions, suggests duplicates,
and exposes editable previews. Relationships based on shared terms are suggestions until
the learner checks them. No uploaded document instructions are executed. React renders
source text as text; the 3D library's HTML node labels are disabled.

## Memory model and evidence

The shared primitive is `R = R0 exp(-days / S)`. Stability must be positive and finite;
invalid inputs are rejected. Scheduling uses `S log(R0 / target)`. The local target is
configurable, default 70%. New concepts use S=2 days, R0=1 and unknown understanding.
This initialization is an assumption, not measured human memory.

Independent successful recall multiplies stability by 1.8 + 0.7×score; partial outcomes
use a smaller update; failures shorten stability. Hint evidence is discounted by 25%
per hint, with a floor. A revealed answer caps independent evidence at 0.25. Initial
retention after assessment is bounded between 0.15 and 1. Stability is bounded between
0.25 and 365 days. These are configurable code-level product parameters, not validated
scientific constants. Every event stores the previous prediction, previous/new stability,
result, method, hints, reveal state, evaluator, confidence, duration and timestamp.

Assessed understanding is set only on committed assessment events, never note views.
Self-reviews do not set understanding. Existing cloud/fixture update policies are retained
for backward compatibility; their exponential calculation delegates to the shared core.

## Planning and past papers

TF-IDF similarity is combined with title/acronym matching. Results retain original question,
year, marks, source, score and explicit confirmation. Similarity scores are not calibrated
probabilities. Only confirmed matches count toward historical frequency; unmatched questions
are possible gaps. Learners can correct, associate, add notes or dismiss them.

Ranking combines 35% projected forgetting, 25% historical frequency, 20% understanding gap,
15% exam urgency and 5% connectivity, normalized to bounded inputs. Unknown understanding
uses a neutral midpoint. A greedy plan fits 3/5-minute estimated concept durations into the
selected budget. The forecast scenario applies a hypothetical independent successful review
today only to concepts in that plan, through the same adaptive engine.

## Voice and optional intelligence

`voice/speech.ts` owns browser recognition, synthesis, real analyser amplitude and stream
cleanup. It requests permission only on an explicit action with consent, cancels recognition
before speaking, preserves finalized/interim text on interruption, and stops tracks on exit.
No MediaRecorder blob or raw audio is persisted. Unsupported recognition and denied permission
leave typed entry available. Vivas/interviews operate on the learner's own concepts.

The command registry returns only enumerated intents. It cannot delete data, make arbitrary
requests or run code. Ambiguous concept matches offer choices. No always-listening service.

The optional loopback server validates inputs/outputs with Zod, grounds extraction in the
supplied source, limits request size/concurrency/daily calls, caches in memory for 15 minutes,
deduplicates requests and aborts after 10 seconds. Quota errors open a one-hour circuit breaker.
It never switches to another paid service. Limits/cache reset on server restart. This developer
adapter is not a publicly deployable multi-user API. Cloud storage is not exposed through it.

## Offline and privacy

A build plugin generates a versioned service-worker static-asset manifest. The shell and
bundled assets are cached; API responses, voice requests and private server data are excluded.
IndexedDB is the authoritative local source, so local reviews need no synchronization queue.
No cross-device sync is implemented. Installation/offline behavior requires a production build
served over HTTPS or localhost. Optional OCR assets and browser speech have separate availability.

The optional notification check operates while the app is open, respects local quiet hours,
snooze and explicit permission, and sends at most one digest per local day. No backend Push
subscription or mobile background wake-up is claimed.
