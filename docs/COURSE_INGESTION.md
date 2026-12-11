# Course upload processing: Synapse reference

Reference: [Ojas-Patil26/synapse](https://github.com/Ojas-Patil26/synapse), inspected at
commit `8b8b85846e634affccbc92456e6fd78032fc4358`. Its MIT license is retained.
The inherited extraction, comparison, skills, Gemini client, S3 and Textract files
were byte-for-byte identical to that commit when this integration was implemented.
The new upload flow calls these modules directly.

The shared Gemini client has since been adapted for current model compatibility:
numeric `thinkingBudget: 0` is sent only to Gemini 2.5, while Gemini 3 requests omit
that legacy field. Permanent request/access/model errors and quota failures are
reported directly instead of being mislabeled as timeouts or retried immediately.
The extraction, comparison and skills prompts and repair rules remain unchanged.
Transient failures receive up to two delayed retries with exponential backoff and
jitter, all within the existing request budget. Failed imports can be retried from
their saved notes without creating another course or uploading the files again.

## How concepts are selected

There is no numeric importance model or keyword-frequency ranking. The
[original extraction prompt](https://github.com/Ojas-Patil26/synapse/blob/8b8b85846e634affccbc92456e6fd78032fc4358/backend/lambda/lib/gemini/extract.ts)
asks Gemini to use only the notes, select 8–20 main concepts (fewer for short notes),
add 0–3 sub-concepts per parent, cap the map at 40 nodes, and return summaries and
prerequisite/related dependencies. The 8–20 range is a prompt instruction, not a
hard validator requirement.

The original repair code removes duplicate labels, normalizes unique keys,
resolves parents, removes grandchildren, caps children and total nodes, and rejects
fewer than three usable concepts. It drops dangling, self, duplicate and
parent-child dependency repeats. Child→parent links become `subconcept` edges.
Connectivity sizes nodes; retention controls colour and confidence the outline.
These properties are separate from concept selection.

## Processing sequence

1. Open **Upload Course** (`/app/upload`), enter a course name and optional semester,
   and select up to five PDF/PNG/JPG/TXT/MD files of at most 10 MB each.
2. **Build my map** checks the local Gemini processor, then reads the sources.
   The form explains that note text and existing course summaries go to Gemini.
3. Join trimmed, nonempty source text in upload order with two newlines. Reject
   fewer than 200 readable characters.
4. Start an asynchronous local job; save sources and a `processing` course to the
   workspace. Poll every two seconds. A saved job ID enables **Resume processing**.
5. Call Synapse's unchanged `extractConcepts`. It uses the first 60,000 characters,
   structured JSON, temperature 0.2, at most 12,000 output tokens, a 150-second
   total budget and an 80-second attempt timeout. The original client validates
   and repairs the output, retries invalid output once and transient failures up to
   twice with backoff, and fails explicitly when unsuccessful.
   This path never substitutes a deterministic graph for a Gemini failure.
6. Before the original 240-second cutoff, concurrently tag skills using top-level
   labels and compare with ready courses. The original prompts and validators
   request 4–8 skills, and up to four genuine shared themes per course pair, with
   1–2 concepts on each side. Optional failures preserve the graph and add warnings.
7. Atomically save concepts, hierarchy, dependencies, cross-course edges, skills,
   source excerpts and connection counts. Initial retention is 1, stability 2 days
   and confidence unassessed. Ingestion is not counted as successful recall.
   Mark `ready` only after persistence succeeds, then open the map. Repeated
   completion polls do not reset reviews. The map discloses truncation and warnings.

New orchestration is in `backend/product/course-ingestion.ts`; local HTTP routes
are in `backend/product/course-routes.ts`; workspace conversion is in
`frontend/src/local/courseGraph.ts`. The original modules stay unchanged under
`backend/lambda/lib/gemini` and `backend/lambda/lib/aws`.

## Local reader versus original AWS reader

`INGEST_TEXT_PROVIDER=browser` is the default. TXT/MD use the decoder, digital PDFs
use PDF.js and photos/scanned PDF pages use Tesseract. This retains the existing
50-page PDF and 150,000-character per-file limits. English OCR assets download on
first use. Browser OCR can differ from Textract, so the resulting model input and
output are not guaranteed identical. This option requires no AWS account.

To use Synapse's original file-reading procedure, set server-only configuration:

```dotenv
INGEST_TEXT_PROVIDER=textract
AWS_REGION=us-east-2
UPLOADS_BUCKET=your_existing_uploads_bucket
```

Provide AWS authentication via an AWS CLI profile/SSO session or server-only
credentials. No AWS resources are created automatically. Configure the bucket's
CORS for PUT from `http://127.0.0.1:5173` with Content-Type; use the original
`serverless.yml` for the S3/Textract permissions and optional 30-day upload lifecycle.

AWS mode obtains an owned presigned S3 URL and PUTs each raw file. The server
checks key ownership and runs Synapse's original readers concurrently with a
100-second deadline per file: TXT/MD read from S3, images call
`DetectDocumentText`, PDFs call `StartDocumentTextDetection` and poll
`GetDocumentTextDetection`, including result pagination. The resulting text enters
the same concept pipeline. S3 objects follow the bucket lifecycle; deleting the
Supabase workspace currently does not delete those objects.

Supabase replaces MongoDB/TimescaleDB for workspace persistence. Local in-process
jobs replace Lambda; they do not survive a server restart. Finished jobs expire
after an hour. Keep the browser open to save completion, or resume within that
hour. These infrastructure differences are intentional, rather than an assertion
that Supabase performs AWS OCR.

## Running and verification

Configure the Gemini key, `AI_PROVIDER=gemini` and `GEMINI_MODEL` in the root `.env`.
The existing `GEMINI_FREE_TIER_ACK=true` guard still requires verification that
paid billing is disabled. For Supabase-authenticated uploads, also set server-side
`SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY`; the root `.env` accepts the existing
`VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` as public-value aliases.

Run `npm run dev` and `npm run dev:ai` in separate terminals. Visit
http://127.0.0.1:5173/app/upload. Manual note confirmation remains at `/app/notes`
and voice capture at `/app/capture`.

`npm test` checks original repair behavior, orchestration, optional failures,
ownership, text bounds, graph persistence and SQL isolation. `npm run test:supabase`
uses intercepted API responses with the real browser and Supabase SDK to test
multi-file processing, polling, hierarchy, links, save/reload and failed imports.
`npm run test:product` covers the existing manual flow and accessibility.
Tests do not contact or provision Gemini/AWS. Live generation, emails and Textract
still require separate verification with configured accounts.
