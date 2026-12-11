# [Your app name]

**See what you'll still remember on exam day, and what to study first.**

A study app for college students. Upload your notes and it builds a map of every concept, predicts when you'll forget each one, and plans your revision around your actual exam dates and past papers.

Built for a hackathon on top of the open-source [Synapse](https://github.com/Ojas-Patil26/synapse) project (MIT). Our additions are listed under [What we added](#what-we-added).

---

## The problem

Before an exam, most students don't know:

- which topics they've already forgotten,
- which topics actually get asked, and
- whether they *understand* a topic or only recognise it.

So they re-read everything, or nothing, the night before.

## What it does

| Feature | What you see |
|---|---|
| **Notes → concept map** | Upload PDFs, photos or text notes for a course. Each concept becomes a node, linked to the concepts it depends on. |
| **Forgetting prediction** | Node colour shows how much you still remember (green → red), using a forgetting curve `R = R0 · e^(-t/S)` that adapts to your own reviews. |
| **Understanding vs memory** | Quizzes set a separate confidence score, drawn as the node outline. "Remembered" and "understood" are tracked apart. |
| **Exam-day forecast** ⭐ | Set an exam date per course (CIE 1, CIE 2, Mid-sem, End-sem, Lab/Viva). Every concept shows its predicted retention *on that day*, e.g. "9 of 10 concepts will be below 50% on Dec 18". |
| **Past-paper weighting** ⭐ | Paste previous-year question papers. Each question is matched to concepts; ones asked 2+ times are tagged **High-yield**. Questions your notes don't cover are listed separately. |
| **Exam plan** ⭐ | One table across all courses, ranked by how much you'll lose by exam day and how often it's asked, with a "review by" date for each concept. |
| **Teach-back** ⭐ | Explain a concept in your own words. You get a score, feedback, and the key ideas you covered or missed. The result updates your map. |

⭐ = added in this project.

## What we added

| File | Purpose |
|---|---|
| `frontend/src/pages/ExamPrep.tsx` | The **Exam prep** page (`/app/exams`): exam dates, past-paper mapping, exam plan, teach-back. |
| `frontend/src/lib/examPrep.ts` | Pure logic: exam-day projection, review-by dates, priority score, question-to-concept matching, teach-back scoring. |
| `frontend/src/state/examPrep.ts` | Local store for exam dates, paper hits and teach-back scores. |
| `frontend/src/components/NodePopup.tsx` | The map popup now shows retention on exam day and the past-paper count. |
| `frontend/src/styles.css` | Styles for the new page (light and dark mode). |

### How the new features work

**Exam-day forecast.** It extends the existing forgetting curve to the exam date:

```
R(exam) = R(now) · e^(-days_until_exam / S)
review_by = now + S · ln(R(now) / 0.5)      // last day before it drops below 50%
```

**Past-paper matching.** Each concept label is turned into keyword phrases plus an acronym (for example, "Constraint Satisfaction Problems" becomes `constraint satisfaction` and `csp`; "Q-Learning" becomes `qlearning`). A question counts toward a concept when all words of one of its phrases appear in it. This runs entirely in the browser, with no AI call.

**Priority.**

```
priority = (1 − R(exam)) · (1 + 0.5 · min(past_paper_hits, 4))
```

**Teach-back (mocked).** The score is 70% coverage of key terms taken from the concept's explanation, 15% length, and 15% for including an example or a "because". A score of 70% or more saves as "Got it"; anything lower saves as "Still shaky".

## Quick start (demo mode, no backend or keys)

Requires Node 20+.

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Sign in with any email and password; demo mode accepts anything.

### 60-second demo

1. Open **Exam prep** in the top bar.
2. On each course card, click **1 week**, then **Use sample paper**, then **Map questions to concepts**.
3. Read the forecast line ("X of N concepts will be below 50%…") and the **High-yield** tags in the exam plan.
4. Click **Teach back** on the top row, write 3–4 sentences, and click **Score my explanation**, then **Save result to my map**.
5. Go to **Home** and click that concept: its colour and its exam-day retention have changed.

## Running with the real backend

The backend (AWS Lambda, MongoDB Atlas, TimescaleDB, Gemini) is unchanged from Synapse. See [ARCHITECTURE.md](ARCHITECTURE.md) and [CONTRACTS.md](CONTRACTS.md), and copy `.env.example` to `.env`.

```bash
cd backend && npm install
npm run migrate
npm run dev        # API on http://localhost:3001
```

## Current limitations

- **Mocked scoring.** Teach-back scoring is keyword-based. To use a real model, replace `scoreTeachBack()` in `lib/examPrep.ts` with a Gemini or Bedrock call that returns the same `{ score, covered, missing, feedback }` shape.
- **Browser-only storage.** Exam dates, paper mappings and teach-back scores are saved in `localStorage`, not on the server.
- **Text-only papers.** Past papers must be pasted as text; PDF or photo upload is not wired in yet.

## Roadmap

- [ ] Daily review planner: schedule each concept a day before it would drop below 50%, within a daily time budget
- [ ] Real AI teach-back scoring, including voice input
- [ ] Past-paper PDF/photo upload through the existing OCR pipeline
- [ ] Lab/viva prep: rapid viva questions and "predict the output" drills
- [ ] Syllabus coverage: highlight syllabus topics missing from your notes
- [ ] WhatsApp/email reminders before a concept fades

## Tech stack

React 18, Vite and TypeScript · react-force-graph · AWS Lambda / API Gateway / Cognito / S3 / Textract · MongoDB Atlas · TimescaleDB · Gemini

## Credits and license

Based on [Synapse](https://github.com/Ojas-Patil26/synapse) by Ojas Patil, used under the MIT License. The original license is kept in [LICENSE](LICENSE). Our additions are also MIT-licensed.
