# Synapse interface adaptation

ReCall reuses the Synapse reference at commit
`8b8b85846e634affccbc92456e6fd78032fc4358` from
https://github.com/Ojas-Patil26/synapse. Ojas Patil's original MIT copyright and
license are preserved in `LICENSE`, alongside an explicit contribution credit.
The upload and map pages also link to the original project.

## Why the map appeared to reload

Every workspace page previously mounted an independent `useWorkspace` state with
`data=null`, started a complete workspace fetch, and installed its own refresh
timer. Opening the map therefore showed loading again, even if another page had
already loaded the same data. The map renderer also unmounted on navigation,
discarding its camera and graph layout. The old SVG renderer had an additional
pointer bug: a deferred state update accessed a cleared drag ref.

`WorkspaceProvider` now owns one session-scoped snapshot and refresh timer for the
whole workspace. It coalesces simultaneous refreshes, rejects stale results after
mutations, and retains loaded data during background refreshes. It is keyed by the
workspace identity and is discarded on sign-out/user changes. Private workspace
data is not stored in a new persistent browser cache for Supabase mode.

After its first visit, Knowledge Map remains mounted inside the workspace shell.
It is hidden and its drawing is paused on other routes. Navigation back retains
the same canvas, pan/zoom, filters and selection. Hidden containers do not resize
the renderer to zero or trigger another fit. A new structural graph still runs its
layout, while data-only updates retain the original renderer's cached positions.
The SVG drag-ref bug is fixed as well, although the primary view now uses canvas.

## What was reused

- `components/GraphView.tsx`: Synapse's original force-directed 2D renderer, course
  hubs, smaller child nodes, prerequisite arrows, related and cross-course links,
  connectedness sizing, hover labels and node-following popup positioning. ReCall
  adds active/hidden handling, a Fit map control and an inset for the review card.
- `components/Legend.tsx`, `NodeGlyph.tsx`, and the original colour interpolation:
  consistent retention fills and assessed-confidence outlines.
- The original upload page's form layout: course name, optional semester and chips,
  folder icon, dashed dropzone, file rows/removal, upload/processing states and
  Build my map action. `features/CourseUpload.tsx` adapts that markup to the current
  import adapter, retains saved-source retries and links to manual notes.
- `synapse.css`: the original theme colours with small-text contrast adjustments,
  plus scoped upload/map styling. The
  displayed app identity remains ReCall. Existing review, exam, voice, 3D and
  accessible-list workflows remain available.

## Output and infrastructure

The course pipeline still uses the inherited extraction, skills and comparison
prompts and repair rules described in `COURSE_INGESTION.md`. The UI changes do not
replace the graph with fixture output or run AI again when the map is opened.
Equivalent prompts and schemas produce the same kind of graph; exact AI text or
node selection can vary with the model and extracted file text.

Supabase remains the workspace database and authentication provider. Local
PDF.js/Tesseract reading remains the default, with the original S3/Textract reader
available only when configured. The modified Gemini client supports the current
model and transient-error retries. No cloud resources are provisioned by this UI
adaptation, and the original AWS deployment is not required to browse saved maps.

## Verification

The Supabase browser test checks that navigating to Library and back uses the
same canvas and camera without another workspace read. It also covers upload,
processing, graph hierarchy, source retries, persistence and sign-out. Optional
`CAPTURE_UI=1 npm run test:supabase` writes desktop/mobile review screenshots to
`/tmp/recall-synapse-ui`. Product checks cover keyboard/accessibility, manual notes,
reviews, voices and mobile behavior; offline checks cover local-mode persistence.
