import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { InterfaceIcon } from "../components/InterfaceIcon";
import { DAY, adapt, decay } from "../../../shared/memory";
import {
  matchPaper,
  plan,
  type PaperMatch,
} from "../../../shared/intelligence";
import { mutate, useWorkspace } from "../local/store";
import { readSource } from "../local/ingest";
import { EmptyState, LoadState, percent } from "./common";
const toLocal = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};
export function Exams() {
  const { data, error } = useWorkspace(),
    [id, setId] = useState(""),
    [paperOpen, setPaperOpen] = useState(false),
    [gapsOpen, setGapsOpen] = useState(false),
    [editing, setEditing] = useState(false),
    [title, setTitle] = useState(""),
    [category, setCategory] = useState("CIE"),
    [date, setDate] = useState(
      toLocal(new Date(Date.now() + 7 * DAY).toISOString()),
    ),
    [courses, setCourses] = useState<string[]>([]),
    [syllabus, setSyllabus] = useState(""),
    [budget, setBudget] = useState(20),
    [paper, setPaper] = useState(""),
    [year, setYear] = useState(new Date().getFullYear() - 1),
    [source, setSource] = useState("Past paper"),
    [matches, setMatches] = useState<PaperMatch[] | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [ocr, setOcr] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (data?.exams.length && !id) setId(data.exams[0].id);
  }, [data, id]);
  const exam = data?.exams.find((e) => e.id === id);
  const concepts = useMemo(
    () =>
      data?.concepts.filter(
        (c) => !exam || exam.courseIds.includes(c.courseId),
      ) ?? [],
    [data, exam],
  );
  const hits = useMemo(() => {
    const out: Record<string, number> = {};
    for (const q of data?.questions ?? [])
      if (q.confirmed && q.conceptId)
        out[q.conceptId] = (out[q.conceptId] ?? 0) + 1;
    return out;
  }, [data]);
  if (!data) return <LoadState error={error} />;
  if (!data.courses.length)
    return (
      <EmptyState
        title="A plan needs a starting point."
        description="Add notes for a course, then set an examination date."
        to="/app/upload"
        action="Add course notes"
      />
    );
  const days = exam
    ? Math.max(0, (Date.parse(exam.date) - Date.now()) / DAY)
    : 7;
  const forecast = concepts.map((c) => ({
    concept: c,
    predicted: decay(days, c.stability, c.retention),
  }));
  const average = forecast.length
    ? forecast.reduce((s, c) => s + c.predicted, 0) / forecast.length
    : 0;
  const queue = plan(
    concepts.filter(
      (c) => Date.parse(data.deferrals?.[c.id] ?? "1970-01-01") <= Date.now(),
    ),
    exam ? [exam] : [],
    hits,
    budget,
  );
  const plannedIds = new Set(queue.map((row) => row.concept.id));
  const planned = forecast.length
    ? forecast.reduce(
        (s, { concept: c, predicted }) =>
          s +
          (plannedIds.has(c.id)
            ? decay(days, adapt(c.stability, 1).stability, 1)
            : predicted),
        0,
      ) / forecast.length
    : 0;
  const questions = data.questions.filter(
    (q) => concepts.some((c) => c.id === q.conceptId) || !q.conceptId,
  );
  const startNew = () => {
    setTitle("");
    setCourses([]);
    setSyllabus("");
    setEditing(true);
  };
  const saveExam = async () => {
    setMessage("");
    try {
      if (
        !title.trim() ||
        !courses.length ||
        !date ||
        Date.parse(date) <= Date.now()
      )
        throw new Error("Add a title, a future date and at least one course.");
      const eid = crypto.randomUUID();
      await mutate((w) =>
        w.exams.push({
          id: eid,
          title: title.trim().slice(0, 100),
          category,
          date: new Date(date).toISOString(),
          courseIds: courses,
          syllabus: syllabus.slice(0, 6000),
          dailyMinutes: budget,
        }),
      );
      setId(eid);
      setEditing(false);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const gaps = questions.filter((q) => !q.conceptId);
  const papers = [...new Set(questions.map((q) => q.source))];
  const meanAt = (d: number, revised: boolean) =>
    concepts.length
      ? concepts.reduce(
          (sum, c) =>
            sum +
            (revised && plannedIds.has(c.id)
              ? decay(d, adapt(c.stability, 1).stability, 1)
              : decay(d, c.stability, c.retention)),
          0,
        ) / concepts.length
      : 0;
  const chartPath = (revised: boolean) =>
    Array.from(
      { length: 31 },
      (_, i) =>
        `${i ? "L" : "M"}${40 + (i / 30) * 740},${240 - meanAt((days * i) / 30, revised) * 210}`,
    ).join(" ");
  return (
    <div className="feature-page exams-feature">
      <div className="section-heading">
        <div className="exam-reference-title">
          <p className="recall-section-index">EXAM PREP</p>
          <h1>
            {exam
              ? `${exam.title} · ${Math.ceil(days)} days`
              : "Your next examination"}
          </h1>
        </div>
        <div className="exam-header-controls">
          {exam && (
            <input
              aria-label="Adjust date"
              type="date"
              value={toLocal(exam.date).slice(0, 10)}
              onChange={(e) => {
                if (e.target.value)
                  void mutate((w) => {
                    w.exams.find((x) => x.id === id)!.date = new Date(
                      e.target.value + "T09:00",
                    ).toISOString();
                  }).catch((e) => setMessage(e.message));
              }}
            />
          )}
          <button
            className="icon-btn"
            aria-label="Add examination"
            onClick={startNew}
          >
            <InterfaceIcon name="plus" />
          </button>
        </div>
      </div>
      {(editing || !data.exams.length) && (
        <section className="panel form-stack exam-form">
          <h2>Create examination</h2>
          <div className="two-fields">
            <label className="field">
              Title
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Database systems internal"
                maxLength={100}
              />
            </label>
            <label className="field">
              Category
              <select
                aria-label="Category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {[
                  "CIE",
                  "Internal assessment",
                  "Mid-semester",
                  "End-semester",
                  "Practical",
                  "Lab examination",
                  "Viva",
                  "Technical interview",
                ].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="field">
            Date and time
            <input
              type="datetime-local"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              min={toLocal(new Date().toISOString())}
            />
          </label>
          <fieldset className="course-choices">
            <legend>Relevant courses</legend>
            {data.courses.map((c) => (
              <label className="check-line" key={c.id}>
                <input
                  type="checkbox"
                  checked={courses.includes(c.id)}
                  onChange={(e) =>
                    setCourses((list) =>
                      e.target.checked
                        ? [...list, c.id]
                        : list.filter((id) => id !== c.id),
                    )
                  }
                />
                {c.name}
              </label>
            ))}
          </fieldset>
          <label className="field">
            Syllabus / scope
            <textarea
              aria-label="Syllabus / scope"
              rows={3}
              value={syllabus}
              onChange={(e) => setSyllabus(e.target.value)}
              placeholder="Topics covered in this examination"
            />
          </label>
          <div className="btn-row">
            <button className="btn btn-primary" onClick={() => void saveExam()}>
              Save examination
            </button>
            {data.exams.length > 0 && (
              <button className="btn" onClick={() => setEditing(false)}>
                Cancel
              </button>
            )}
          </div>
        </section>
      )}
      {exam && (
        <>
          <div
            className="forecast-chart"
            role="img"
            aria-label={`Average predicted retention: no further revision ${percent(average)}; successful revision scenario ${percent(planned)}.`}
          >
            <svg
              className="forecast-plot"
              viewBox="0 0 960 290"
              preserveAspectRatio="xMidYMid meet"
              aria-hidden="true"
            >
              <line
                x1="40"
                x2="780"
                y1="135"
                y2="135"
                stroke="var(--border)"
                strokeDasharray="4 6"
              />
              <text x="40" y="126">
                50% risk line
              </text>
              <line x1="40" x2="780" y1="240" y2="240" stroke="var(--border)" />
              <path d={chartPath(false)} className="baseline-path" />
              <path d={chartPath(true)} className="scenario-path" />
              <text
                className="scenario-label"
                x="800"
                y={240 - planned * 210 - 8}
              >
                {percent(planned)} with plan
              </text>
              <text x="800" y={Math.min(235, 240 - average * 210 + 16)}>
                {percent(average)} without
              </text>
              <text x="40" y="272">
                Today
              </text>
              <text x="780" y="272" textAnchor="end">
                {new Date(exam.date).toLocaleDateString(undefined, {
                  day: "numeric",
                  month: "short",
                })}{" "}
                · exam day
              </text>
            </svg>
          </div>
          <p className="forecast-caption">
            Estimated retention, not an exam score. The plan scenario assumes
            successful independent recall today.{" "}
            {concepts.filter((c) => c.confidence === null).length} concepts have
            no understanding assessment.
          </p>
          <div className="exam-reference-columns">
            <section>
              <div className="exam-plan-heading">
                <h2>
                  Today’s plan · {queue.reduce((n, q) => n + q.minutes, 0)} min
                </h2>
                <Link
                  className="btn btn-small"
                  aria-label="Start timed recall"
                  to={"/app/review?minutes=" + budget + "&exam=" + id}
                >
                  <InterfaceIcon name="play" size={14} /> Start
                </Link>
              </div>
              {queue.map((item, i) => (
                <Link
                  className="exam-plan-item"
                  key={item.concept.id}
                  to={
                    "/app/review?concept=" +
                    item.concept.id +
                    "&method=teach-back"
                  }
                >
                  <span className="plan-number">{i + 1}</span>
                  <div className="plan-item-copy">
                    <h3>
                      {item.concept.label} <small>· {item.minutes} min</small>
                    </h3>
                    <p>{item.reasons.join(" · ")}</p>
                  </div>
                  <InterfaceIcon name="arrow" size={16} />
                </Link>
              ))}
              <details className="plan-options">
                <summary>Adjust plan</summary>
                <div className="filter-bar">
                  <label className="field">
                    Examination
                    <select
                      aria-label="Examination"
                      value={id}
                      onChange={(e) => setId(e.target.value)}
                    >
                      {data.exams.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    Study time today
                    <select
                      aria-label="Study time today"
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value))}
                    >
                      {[3, 5, 10, 20, 30, 60, 90].map((n) => (
                        <option key={n} value={n}>
                          {n} minutes
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className="help-text">
                  Ranking uses forgetting risk (35%), confirmed paper frequency
                  (25%), assessed understanding gap (20%), urgency (15%) and
                  connectivity (5%). Initial product assumptions. Scope:{" "}
                  {exam.syllabus || "All concepts in selected courses."}
                </p>
              </details>
            </section>
            <aside className="exam-side">
              <section>
                <h2>{gaps.length} questions not in your map</h2>
                {gaps.slice(0, 2).map((q) => (
                  <p key={q.id}>{q.text}</p>
                ))}
                {gaps.length > 0 ? (
                  <button
                    className="text-button"
                    onClick={() => {
                      setGapsOpen(true);
                      setTimeout(
                        () =>
                          document
                            .querySelector(".coverage-gaps")
                            ?.scrollIntoView({ behavior: "smooth" }),
                        50,
                      );
                    }}
                  >
                    Resolve gaps →
                  </button>
                ) : (
                  <p>Your saved questions have concept mappings.</p>
                )}
              </section>
              <section>
                <h2 className="past-papers-heading">PAST PAPERS</h2>
                <p>
                  {papers.length} papers ·{" "}
                  {[...new Set(questions.map((q) => q.year))].sort().join(", ")}
                </p>
                <p>
                  Frequent:{" "}
                  {concepts
                    .filter((c) => hits[c.id] >= 2)
                    .map((c) => c.label)
                    .slice(0, 3)
                    .join(", ") || "More confirmed paper evidence needed"}
                </p>
                <button
                  className="text-button"
                  onClick={() => {
                    setPaperOpen(true);
                    setTimeout(
                      () =>
                        document
                          .querySelector(".paper-workspace")
                          ?.scrollIntoView({ behavior: "smooth" }),
                      50,
                    );
                  }}
                >
                  Add paper
                </button>
              </section>
            </aside>
          </div>
          <details
            className="paper-workspace"
            open={paperOpen}
            onToggle={(e) => setPaperOpen(e.currentTarget.open)}
          >
            <summary>Add or match a past paper</summary>
            <div className="section-heading">
              <div>
                <p className="recall-section-index">PAST-PAPER EVIDENCE</p>
                <h2>What has actually been asked?</h2>
              </div>
            </div>
            <div className="two-fields">
              <section className="panel form-stack">
                <label className="field">
                  Original paper / source name
                  <input
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                    maxLength={100}
                  />
                </label>
                <label className="field">
                  Examination year
                  <input
                    type="number"
                    min={1950}
                    max={new Date().getFullYear()}
                    value={year}
                    onChange={(e) => setYear(Number(e.target.value))}
                  />
                </label>
                <label className="field">
                  Questions
                  <textarea
                    aria-label="Questions"
                    rows={7}
                    value={paper}
                    onChange={(e) => {
                      setPaper(e.target.value);
                      setMatches(null);
                    }}
                    placeholder="Q1. Explain database indexing. [8 marks]"
                    maxLength={150000}
                  />
                </label>
                <label className="field">
                  Import a paper
                  <input
                    type="file"
                    accept=".pdf,.txt,.md,.png,.jpg,.jpeg"
                    disabled={busy}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      abort.current = new AbortController();
                      setBusy(true);
                      void readSource(file, {
                        signal: abort.current.signal,
                        ocr,
                        progress: setMessage,
                      })
                        .then((s) => {
                          setPaper(s.text);
                          setSource(s.name);
                          setMessage(
                            "Paper extracted. Review the text, then match questions.",
                          );
                        })
                        .catch((e) => setMessage(e.message))
                        .finally(() => setBusy(false));
                      e.target.value = "";
                    }}
                  />
                </label>
                <label className="check-line">
                  <input
                    type="checkbox"
                    checked={ocr}
                    onChange={(e) => setOcr(e.target.checked)}
                  />
                  Allow optional English OCR download for scanned papers and
                  images.
                </label>
                <div className="btn-row">
                  <button
                    className="btn btn-primary"
                    disabled={busy || paper.trim().length < 10}
                    onClick={() => {
                      setMatches(matchPaper(paper, concepts, year, source));
                      setMessage(
                        "Suggested matches need your confirmation. Unmatched questions are potential coverage gaps.",
                      );
                    }}
                  >
                    Match paper to concepts
                  </button>
                  {data.demo && (
                    <button
                      className="btn"
                      onClick={() =>
                        setPaper(
                          concepts
                            .slice(0, 3)
                            .map(
                              (c, i) =>
                                `Q${i + 1}. Explain ${c.label} with an example. [5 marks]`,
                            )
                            .join("\n") +
                            "\nQ4. Explain conflict serializability with a precedence graph. [8 marks]",
                        )
                      }
                    >
                      Use sample paper
                    </button>
                  )}
                  {busy && (
                    <button
                      className="btn"
                      onClick={() => abort.current?.abort()}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </section>
              <section className="panel">
                <h3>Review suggested matches</h3>
                {!matches && (
                  <p className="empty-copy">
                    Match a paper to see original questions, confidence
                    estimates, and possible gaps.
                  </p>
                )}
                {matches?.map((q, i) => (
                  <article className="paper-question" key={q.id}>
                    <p>{q.text}</p>
                    <small>
                      {q.marks} marks · {q.year} · {percent(q.confidence)} text
                      similarity, not calibrated confidence
                    </small>
                    <label className="field">
                      Matched concept
                      <select
                        aria-label="Matched concept"
                        value={q.conceptId ?? ""}
                        onChange={(e) =>
                          setMatches((items) =>
                            items!.map((x, j) =>
                              j === i
                                ? {
                                    ...x,
                                    conceptId: e.target.value || null,
                                    confidence: e.target.value ? 1 : 0,
                                  }
                                : x,
                            ),
                          )
                        }
                      >
                        <option value="">Unmatched · potential gap</option>
                        {concepts.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    {!q.conceptId && (
                      <Link to="/app/upload">
                        Add source material for this gap ↗
                      </Link>
                    )}
                  </article>
                ))}
                {matches && (
                  <button
                    className="btn btn-primary"
                    onClick={() =>
                      void mutate((w) => {
                        if (
                          !source.trim() ||
                          !Number.isInteger(year) ||
                          year < 1950 ||
                          year > new Date().getFullYear()
                        )
                          throw new Error(
                            "Enter a source name and valid examination year.",
                          );
                        w.questions = w.questions.filter(
                          (q) => q.source !== source,
                        );
                        w.questions.push(
                          ...matches.map((q) => ({
                            ...q,
                            id: crypto.randomUUID(),
                            confirmed: !!q.conceptId,
                          })),
                        );
                      })
                        .then(() => {
                          setMatches(null);
                          setMessage(
                            "Confirmed mappings saved. Frequencies and your study plan are updated.",
                          );
                        })
                        .catch((e) => setMessage(e.message))
                    }
                  >
                    Confirm paper mappings
                  </button>
                )}
              </section>
            </div>
          </details>
          <details
            className="coverage-gaps"
            open={gapsOpen}
            onToggle={(e) => setGapsOpen(e.currentTarget.open)}
          >
            <summary>Coverage gaps and historical evidence</summary>

            <p className="help-text">
              Unmatched questions may indicate missing notes or wording the
              local matcher did not recognize. They are not proof that the topic
              is absent.
            </p>
            {questions.map((q) => (
              <article className="paper-question" key={q.id}>
                <p>{q.text}</p>
                <small>
                  {q.source} · {q.year} · {q.marks} marks
                </small>
                <label className="field">
                  Confirm or correct concept
                  <select
                    aria-label="Confirm or correct concept"
                    value={q.conceptId ?? ""}
                    onChange={(e) =>
                      void mutate((w) => {
                        const question = w.questions.find(
                          (x) => x.id === q.id,
                        )!;
                        question.conceptId = e.target.value || null;
                        question.confirmed = !!e.target.value;
                      }).catch((e) => setMessage(e.message))
                    }
                  >
                    <option value="">Unmatched · potential coverage gap</option>
                    {data.concepts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
                {!q.conceptId && (
                  <div className="btn-row">
                    <Link to="/app/upload">Add notes for this topic ↗</Link>
                    <button
                      className="text-button"
                      onClick={() =>
                        void mutate((w) => {
                          w.questions = w.questions.filter(
                            (x) => x.id !== q.id,
                          );
                        }).catch((e) => setMessage(e.message))
                      }
                    >
                      Dismiss question
                    </button>
                  </div>
                )}
              </article>
            ))}
          </details>
        </>
      )}
      {message && (
        <p className="note note-info" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
