import { Link } from "react-router-dom";
import { useState } from "react";
import { plan } from "../../../shared/intelligence";
import { DAY, decay } from "../../../shared/memory";
import { useWorkspace } from "../local/store";
import { EmptyState, LoadState, percent } from "./common";
import { InterfaceIcon } from "../components/InterfaceIcon";
import { memoryStatus, shortCourse } from "./presentation";
import { mutate } from "../local/store";
import {
  activityLevel,
  dailyCounts,
  dayKey,
  streakSummary,
} from "../lib/streak";
export function Dashboard() {
  const { data, error } = useWorkspace(),
    [minutes, setMinutes] = useState(5),
    [saving, setSaving] = useState("");
  if (!data) return <LoadState error={error} />;
  if (!data.preferences.goal && !data.demo)
    return (
      <div className="feature-page onboarding">
        <h1>What are you learning for?</h1>
        <p className="lede">
          One choice to get started. You can change it in Settings.
        </p>
        <div className="goal-options">
          {[
            "College examinations",
            "Technical learning",
            "Interview preparation",
            "General knowledge retention",
          ].map((goal) => (
            <button
              className="panel goal-option"
              key={goal}
              onClick={() =>
                void mutate((w) => {
                  w.preferences.goal = goal;
                }).catch((e) => setSaving(e.message))
              }
            >
              {goal}
              <InterfaceIcon name="arrow" />
            </button>
          ))}
        </div>
        {saving && <p role="alert">{saving}</p>}
      </div>
    );
  if (!data.concepts.length)
    return (
      <EmptyState
        title="Keep your first idea."
        description="Paste a few notes, import a file, or capture something you just learned. Confirm a concept and your map begins."
        to="/app/upload"
        action="Add your first notes"
      />
    );
  const hits: Record<string, number> = {};
  for (const q of data.questions)
    if (q.confirmed && q.conceptId)
      hits[q.conceptId] = (hits[q.conceptId] ?? 0) + 1;
  const available = data.concepts.filter(
    (c) => Date.parse(data.deferrals?.[c.id] ?? "1970-01-01") <= Date.now(),
  );
  const queue = plan(available, data.exams, hits, 240).slice(0, 5);
  const totalMinutes = queue.reduce((sum, item) => sum + item.minutes, 0);
  const exam = data.exams
    .filter((e) => Date.parse(e.date) > Date.now())
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))[0];
  const days = exam ? Math.ceil((Date.parse(exam.date) - Date.now()) / DAY) : 0;
  const examNodes = data.concepts.filter((c) =>
    exam?.courseIds.includes(c.courseId),
  );
  const projection = examNodes.map((c) =>
    decay(
      Math.max(0, (Date.parse(exam!.date) - Date.now()) / DAY),
      c.stability,
      c.retention,
    ),
  );
  const atRisk = projection.filter((r) => r < 0.5).length;
  const distribution = [
    projection.filter((r) => r >= 0.75).length,
    projection.filter((r) => r >= 0.5 && r < 0.75).length,
    projection.filter((r) => r >= 0.35 && r < 0.5).length,
    projection.filter((r) => r < 0.35).length,
  ];
  const observed = data.reviews.filter(
    (r) =>
      r.method !== "self-review" &&
      r.hints === 0 &&
      !r.revealed &&
      Date.parse(r.at) > Date.now() - 30 * DAY,
  );
  const recallSuccess = observed.length
    ? observed.filter((r) => r.score >= 0.7).length / observed.length
    : null;
  const average =
    data.concepts.reduce((sum, c) => sum + c.retention, 0) /
    data.concepts.length;
  const target = data.preferences.target ?? 0.7,
    counts = dailyCounts(data.reviews.map((r) => r.at)),
    streak = streakSummary(counts),
    today = new Date(),
    week = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() - 6 + i);
      return { date: d, count: counts.get(dayKey(d)) ?? 0 };
    }),
    weekTotal = week.reduce((n, d) => n + d.count, 0),
    due = data.concepts.filter((c) => c.retention < target),
    courses = data.courses
      .map((course) => {
        const concepts = data.concepts.filter((c) => c.courseId === course.id);
        return {
          course,
          concepts,
          due: concepts
            .filter((c) => c.retention < target)
            .sort((a, b) => a.retention - b.retention),
          retention: concepts.length
            ? concepts.reduce((n, c) => n + c.retention, 0) / concepts.length
            : 0,
        };
      })
      .filter((c) => c.concepts.length);
  return (
    <div className="feature-page dashboard reference-dashboard home-full">
      <header className="section-heading home-heading-reference">
        <div>
          <p className="home-date">
            {today.toLocaleDateString(undefined, {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
          </p>
          <h1>
            {queue.length
              ? `${queue.length} concepts need you today`
              : "You’re up to date"}
          </h1>
          <p className="lede">
            About {totalMinutes} minutes
            {exam
              ? ` · ${exam.title} in ${days} day${days === 1 ? "" : "s"}`
              : " · a little practice goes a long way"}
          </p>
        </div>
        <Link
          className="btn btn-primary home-start"
          to={`/app/review?minutes=${Math.max(totalMinutes, 3)}`}
        >
          <InterfaceIcon name="play" size={15} />
          Start review
        </Link>
      </header>
      <dl className="home-stats" aria-label="Summary">
        <div data-stat="streak">
          <dt>Current streak</dt>
          <dd>
            {streak.current}
            <small> {streak.current === 1 ? "day" : "days"}</small>
          </dd>
        </div>
        <div data-stat="due">
          <dt>Pending revisions</dt>
          <dd>
            {due.length}
            <small> / {data.concepts.length}</small>
          </dd>
        </div>
        <div data-stat="retention">
          <dt>Average retention</dt>
          <dd>{percent(average)}</dd>
        </div>
        <div data-stat="recall">
          <dt>Recall success · 30 days</dt>
          <dd>{recallSuccess === null ? "—" : percent(recallSuccess)}</dd>
        </div>
      </dl>
      <div className="home-grid">
        <section
          className="review-queue home-card"
          aria-labelledby="home-review-title"
        >
          <div className="home-card-head">
            <h2 id="home-review-title">Today’s review</h2>
            <Link to="/app/review">Open Review</Link>
          </div>
          {queue.map(({ concept, minutes: duration, projected }) => {
            const course = data.courses.find((c) => c.id === concept.courseId),
              history = data.reviews.filter((r) => r.conceptId === concept.id),
              assessed = history.length > 0;
            const age = Math.max(
              0,
              Math.floor(
                (Date.now() -
                  Date.parse(
                    data.concepts.find((c) => c.id === concept.id)!
                      .lastReviewed,
                  )) /
                  DAY,
              ),
            );
            const reason = hits[concept.id]
              ? `asked in ${hits[concept.id]} past paper${hits[concept.id] === 1 ? "" : "s"}`
              : !assessed
                ? "never assessed"
                : exam?.courseIds.includes(concept.courseId) && projected < 0.5
                  ? "fades before your exam"
                  : `not reviewed for ${age} day${age === 1 ? "" : "s"}`;
            return (
              <Link
                className="queue-item reference-review-row"
                key={concept.id}
                to={`/app/review?concept=${concept.id}`}
                aria-label={`Review ${concept.label}, ${duration} minutes`}
              >
                <i
                  className={`memory-dot ${memoryStatus(concept.retention, assessed)}`}
                  aria-hidden="true"
                />
                <span className="reference-review-copy">
                  <strong>{concept.label}</strong>
                  <small>
                    {shortCourse(course?.name ?? "")}
                    <span className="queue-reason"> · {reason}</span>
                  </small>
                </span>
                <span className="reference-review-value">
                  {assessed ? percent(concept.retention) : "—"}
                </span>
                <InterfaceIcon name="arrow" size={16} />
              </Link>
            );
          })}
          {!queue.length && (
            <p className="empty-copy">
              Your postponed concepts will return when they’re due. Add notes to
              keep learning.
            </p>
          )}
        </section>
        <aside className="home-side">
          <section className="home-card exam-glance">
            <h2>Next exam</h2>
            {exam ? (
              <>
                <p className="home-exam-title">
                  <strong>{exam.title}</strong>
                  <span>
                    in {days} day{days === 1 ? "" : "s"}
                  </span>
                </p>
                <div
                  className="retention-strip"
                  role="img"
                  aria-label="Predicted exam-day retention distribution"
                >
                  {distribution.map((count, i) => (
                    <span
                      key={i}
                      style={{ flex: Math.max(count, 0.01) }}
                      className={["strong", "moderate", "declining", "risk"][i]}
                    />
                  ))}
                </div>
                <p>
                  <strong>
                    {atRisk} of {examNodes.length}
                  </strong>{" "}
                  concepts below 50% on exam day
                </p>
                <Link to="/app/exams">See exam plan</Link>
              </>
            ) : (
              <>
                <p>No exam scheduled.</p>
                <Link to="/app/exams">Add an exam</Link>
              </>
            )}
          </section>
          <section className="home-card home-week">
            <h2>This week</h2>
            <ol
              className="home-week-days"
              aria-label="Reviews in the last 7 days"
            >
              {week.map(({ date, count }) => (
                <li
                  key={dayKey(date)}
                  className={dayKey(date) === dayKey(today) ? "is-today" : ""}
                >
                  <span
                    className="home-week-dot"
                    data-level={activityLevel(count)}
                    aria-hidden="true"
                  />
                  <span aria-hidden="true">
                    {date.toLocaleDateString(undefined, { weekday: "narrow" })}
                  </span>
                  <span className="sr-only">
                    {date.toLocaleDateString(undefined, {
                      weekday: "long",
                    })}
                    : {count} {count === 1 ? "review" : "reviews"}
                  </span>
                </li>
              ))}
            </ol>
            <p>
              <strong>{weekTotal}</strong>{" "}
              {weekTotal === 1 ? "review" : "reviews"} this week
            </p>
            <Link to="/app/progress">See your streak</Link>
          </section>
          <section className="home-card session-budget">
            <h2>Short on time?</h2>
            <div className="budget-options">
              {[3, 5, 10, 20].map((n) => (
                <Link
                  key={n}
                  className={`chip${minutes === n ? " is-on" : ""}`}
                  to={`/app/review?minutes=${n}`}
                  onClick={() => setMinutes(n)}
                >
                  {n} min
                </Link>
              ))}
            </div>
          </section>
        </aside>
      </div>
      <section className="home-courses" aria-labelledby="home-courses-title">
        <div className="home-section-head">
          <h2 id="home-courses-title">Your courses</h2>
          <Link to="/app/library">Library</Link>
        </div>
        <ul>
          {courses.map(({ course, concepts, due: courseDue, retention }) => (
            <li key={course.id}>
              <Link
                className="home-course"
                to={
                  courseDue.length
                    ? `/app/review?concepts=${courseDue
                        .slice(0, 5)
                        .map((c) => c.id)
                        .join(",")}`
                    : `/app/library?concept=${concepts[0].id}`
                }
                aria-label={
                  courseDue.length
                    ? `Review ${course.name}: ${courseDue.length} due`
                    : `Open ${course.name} in the Library`
                }
              >
                <strong>{course.name}</strong>
                <small>
                  {concepts.length}{" "}
                  {concepts.length === 1 ? "concept" : "concepts"}
                  {" · "}
                  {courseDue.length
                    ? `${courseDue.length} due`
                    : "all on track"}
                </small>
                <span className="home-course-bar" aria-hidden="true">
                  <span
                    className={memoryStatus(retention)}
                    style={{ width: `${Math.round(retention * 100)}%` }}
                  />
                </span>
                <span className="home-course-value">{percent(retention)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <nav className="home-actions" aria-label="Study tools">
        {(
          [
            [
              "upload",
              "/app/upload",
              "Add notes",
              "Upload a course or paste notes",
            ],
            ["mic", "/app/voice", "Voice Studio", "Practise answering aloud"],
            ["ask", "/app/ask", "Ask AI", "Ask about your own notes"],
            [
              "exams",
              "/app/exams",
              "Exam Prep",
              "Check a paper, plan your exam",
            ],
          ] as const
        ).map(([icon, to, title, hint]) => (
          <Link key={to} to={to} className="home-action">
            <InterfaceIcon name={icon} size={18} />
            <span>
              <strong>{title}</strong>
              <small>{hint}</small>
            </span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
