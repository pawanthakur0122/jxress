// Exam prep: exam-day forecast per course, past-paper (PYQ) weighting, and teach-back.
import { useEffect, useMemo, useRef, useState } from "react";
import { api, ApiRequestError } from "../api";
import { NodeGlyph } from "../components/NodeGlyph";
import { FORGET_THRESHOLD, type ConceptNode, type Course } from "../contracts";
import {
  SAMPLE_PAPERS,
  daysUntil,
  examPriority,
  isHighYield,
  mapPaper,
  retentionOnDate,
  reviewByDate,
  scoreTeachBack,
  type TeachBackResult,
} from "../lib/examPrep";
import { pct } from "../lib/format";
import { ALL, useData } from "../state/data";
import { useExamPrep } from "../state/examPrep";
import { useGuideEntry } from "../state/useGuideEntry";

const DAY_MS = 86_400_000;
const isoIn = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
const shortDate = (d: string | Date) => new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export function ExamPrep() {
  const { graphs, loadGraph } = useData();
  const { state } = useExamPrep();
  const [teachId, setTeachId] = useState<string | null>(null);

  useEffect(() => {
    void loadGraph(ALL).catch(() => undefined);
  }, [loadGraph]);

  const graph = graphs[ALL];
  const courses = graph?.courses.filter((c) => c.status === "ready") ?? [];

  const rows = useMemo(() => {
    if (!graph) return [];
    return graph.nodes
      .filter((n) => state.exams[n.courseId])
      .map((n) => {
        const exam = state.exams[n.courseId];
        const projected = retentionOnDate(n, exam.date);
        const hits = state.pyqHits[n.id] ?? 0;
        return { node: n, exam, projected, hits, priority: examPriority(projected, hits), reviewBy: reviewByDate(n) };
      })
      .sort((a, b) => b.priority - a.priority);
  }, [graph, state]);

  if (!graph) return <div className="page-center muted">Loading…</div>;
  const teachNode = graph.nodes.find((n) => n.id === teachId) ?? null;

  return (
    <div className="page exam-page">
      <h1>Exam prep</h1>
      <p className="muted exam-lede">
        Set your exam dates to see what you'll still remember on the day. Paste past papers to find the high-yield concepts, then
        explain the weakest ones in your own words.
      </p>

      <div className="exam-courses">
        {courses.map((c) => (
          <CourseExamCard key={c.id} course={c} nodes={graph.nodes.filter((n) => n.courseId === c.id)} />
        ))}
      </div>

      <section className="card exam-plan">
        <h2>Exam plan, most at risk first</h2>
        {rows.length === 0 ? (
          <p className="muted">Set an exam date above to build the plan.</p>
        ) : (
          <div className="plan-table" role="table">
            <div className="plan-row plan-head" role="row">
              <span>Concept</span>
              <span>Now</span>
              <span>On exam day</span>
              <span>Past papers</span>
              <span>Teach-back</span>
              <span>Review by</span>
              <span />
            </div>
            {rows.map(({ node, exam, projected, hits, reviewBy }) => {
              const tb = state.teachBack[node.id];
              return (
                <div className={`plan-row${teachId === node.id ? " is-active" : ""}`} role="row" key={node.id}>
                  <span className="plan-concept">
                    <NodeGlyph retention={node.retention} confidence={node.confidence} r={5} />
                    <span>
                      <strong>{node.label}</strong>
                      <small className="muted">
                        {courses.find((c) => c.id === node.courseId)?.name} · {exam.label} {shortDate(exam.date)}
                      </small>
                    </span>
                  </span>
                  <span>{pct(node.retention)}</span>
                  <span className={projected < FORGET_THRESHOLD ? "risk" : "safe"}>{pct(projected)}</span>
                  <span>
                    {hits > 0 ? (
                      <span className={`pill${isHighYield(hits) ? " pill-hot" : ""}`}>
                        {isHighYield(hits) ? "High-yield · " : ""}
                        {hits}×
                      </span>
                    ) : (
                      <span className="muted">-</span>
                    )}
                  </span>
                  <span>{tb ? pct(tb.score) : <span className="muted">-</span>}</span>
                  <span>{reviewBy ? (reviewBy < new Date(exam.date) ? shortDate(reviewBy) : "after exam") : <span className="risk">now</span>}</span>
                  <span>
                    <button className="btn btn-small" onClick={() => setTeachId(node.id)}>
                      Teach back
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {teachNode && <TeachBack key={teachNode.id} node={teachNode} onClose={() => setTeachId(null)} />}
    </div>
  );
}

function CourseExamCard({ course, nodes }: { course: Course; nodes: ConceptNode[] }) {
  const { state, update } = useExamPrep();
  const exam = state.exams[course.id];
  const [paper, setPaper] = useState(state.papers[course.id] ?? "");
  const [unmatched, setUnmatched] = useState<string[] | null>(null);
  const [mapped, setMapped] = useState<{ total: number; concepts: number } | null>(null);

  const setExam = (patch: Partial<{ label: string; date: string }>) =>
    update((s) => ({ ...s, exams: { ...s.exams, [course.id]: { ...(s.exams[course.id] ?? { label: "End-sem", date: isoIn(7) }), ...patch } } }));

  const atRisk = exam ? nodes.filter((n) => retentionOnDate(n, exam.date) < FORGET_THRESHOLD).length : 0;
  const days = exam ? daysUntil(exam.date) : 0;

  const runMapping = () => {
    const res = mapPaper(paper, nodes);
    update((s) => {
      const pyqHits = { ...s.pyqHits };
      for (const n of nodes) delete pyqHits[n.id];
      return { ...s, papers: { ...s.papers, [course.id]: paper }, pyqHits: { ...pyqHits, ...res.hits } };
    });
    setUnmatched(res.unmatched);
    setMapped({ total: res.total, concepts: Object.keys(res.hits).length });
  };

  return (
    <section className="card exam-card">
      <h2>{course.name}</h2>

      <div className="exam-fields">
        <label>
          <span>Exam</span>
          <select value={exam?.label ?? "End-sem"} onChange={(e) => setExam({ label: e.target.value })}>
            {["CIE 1", "CIE 2", "Mid-sem", "End-sem", "Lab exam / Viva"].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Date</span>
          <input type="date" min={isoIn(0)} value={exam?.date ?? ""} onChange={(e) => e.target.value && setExam({ date: e.target.value })} />
        </label>
      </div>
      <div className="chip-row">
        {[
          ["In 3 days", 3],
          ["1 week", 7],
          ["2 weeks", 14],
          ["1 month", 30],
        ].map(([l, d]) => (
          <button key={l} type="button" className="chip" onClick={() => setExam({ date: isoIn(d as number) })}>
            {l}
          </button>
        ))}
      </div>

      {exam && (
        <p className={`forecast ${atRisk > 0 ? "forecast-bad" : "forecast-ok"}`}>
          <strong>
            {atRisk} of {nodes.length} concepts
          </strong>{" "}
          will be below 50% on {shortDate(exam.date)} ({days <= 0 ? "today" : `in ${days} day${days === 1 ? "" : "s"}`}) if you don't review.
        </p>
      )}

      <details className="pyq" open={!state.papers[course.id]}>
        <summary>Past papers {state.papers[course.id] ? "(mapped)" : ""}</summary>
        <textarea
          rows={5}
          value={paper}
          placeholder={"Paste previous-year questions, one per line or numbered Q1., Q2. …"}
          onChange={(e) => setPaper(e.target.value)}
        />
        <div className="btn-row">
          <button className="btn btn-small btn-primary" disabled={paper.trim().length < 10} onClick={runMapping}>
            Map questions to concepts
          </button>
          {SAMPLE_PAPERS[course.id] && (
            <button className="btn btn-small btn-quiet" onClick={() => setPaper(SAMPLE_PAPERS[course.id])}>
              Use sample paper
            </button>
          )}
        </div>
        {mapped && (
          <p className="note note-info">
            {mapped.total} questions matched {mapped.concepts} concepts.
            {unmatched && unmatched.length > 0 && ` ${unmatched.length} question${unmatched.length === 1 ? "" : "s"} aren't covered by your notes:`}
          </p>
        )}
        {unmatched && unmatched.length > 0 && (
          <ul className="unmatched">
            {unmatched.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        )}
      </details>
    </section>
  );
}

function TeachBack({ node, onClose }: { node: ConceptNode; onClose: () => void }) {
  const { entry } = useGuideEntry(node.id);
  const { applyNode } = useData();
  const { update } = useExamPrep();
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<TeachBackResult | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);

  const reference = [entry?.summary, entry?.explanation].filter(Boolean).join(" ");

  const score = async () => {
    setBusy(true);
    setSaved(null);
    await new Promise((r) => setTimeout(r, 600)); // stands in for the LLM call
    const r = scoreTeachBack(answer, reference || node.label);
    setResult(r);
    update((s) => ({ ...s, teachBack: { ...s.teachBack, [node.id]: { score: r.score, at: new Date().toISOString() } } }));
    setBusy(false);
  };

  // A strong explanation counts as a "Got it" review; a weak one marks the concept shaky.
  const save = async () => {
    if (!result) return;
    setBusy(true);
    try {
      const { node: next } = await api.postReview({ conceptId: node.id, rating: result.score >= 0.7 ? "got-it" : "still-shaky" });
      applyNode(next);
      setSaved(result.score >= 0.7 ? "Saved as understood. Retention is back to 100%." : `Saved as shaky. Retention is now ${pct(next.retention)}.`);
    } catch (e) {
      setSaved(e instanceof ApiRequestError ? e.message : "Could not save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section ref={ref} className="card teach" aria-label={`Teach back ${node.label}`}>
      <div className="teach-head">
        <h2>Teach back: {node.label}</h2>
        <button className="btn btn-small btn-quiet" onClick={onClose}>
          Close
        </button>
      </div>
      <p className="muted">Explain it as if to a classmate who missed the lecture. No notes. Include an example.</p>
      <textarea rows={6} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={`In my own words, ${node.label} is…`} />
      <div className="btn-row">
        <button className="btn btn-primary btn-small" disabled={busy || answer.trim().length < 5} onClick={score}>
          {busy && !result ? "Scoring…" : "Score my explanation"}
        </button>
        {result && (
          <button className="btn btn-small" disabled={busy} onClick={save}>
            Save result to my map
          </button>
        )}
      </div>

      {result && (
        <div className="teach-result">
          <div className="teach-score">
            <span className={result.score >= 0.7 ? "safe" : "risk"}>{pct(result.score)}</span>
            <small className="muted">understanding</small>
          </div>
          <div>
            <ul className="teach-feedback">
              {result.feedback.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            <p className="terms">
              {result.covered.map((t) => (
                <span key={t} className="pill pill-ok">
                  ✓ {t}
                </span>
              ))}
              {result.missing.map((t) => (
                <span key={t} className="pill pill-miss">
                  {t}
                </span>
              ))}
            </p>
          </div>
        </div>
      )}
      {saved && <p className="note note-ok">{saved}</p>}
    </section>
  );
}
