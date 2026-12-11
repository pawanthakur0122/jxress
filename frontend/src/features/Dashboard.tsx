import { Link } from "react-router-dom";
import { useState } from "react";
import { plan } from "../../../shared/intelligence";
import { DAY, decay } from "../../../shared/memory";
import { useWorkspace } from "../local/store";
import { EmptyState, LoadState, percent } from "./common";
import { InterfaceIcon } from "../components/InterfaceIcon";
import { memoryStatus, shortCourse } from "./presentation";
import { mutate } from "../local/store";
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
  return (
    <div className="feature-page dashboard reference-dashboard">
      <header className="section-heading home-heading-reference">
        <div>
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
      <div className="dashboard-columns">
        <section className="review-queue" aria-label="Today’s review">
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
        <aside className="dashboard-side">
          {exam && (
            <section className="exam-glance">
              <h2>
                {exam.title} · {days} days
              </h2>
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
                concepts will be below 50% on exam day.
              </p>
              <Link to="/app/exams">See exam plan</Link>
            </section>
          )}
          <section className="session-budget">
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
          <section className="memory-overview">
            <h2>Your memory</h2>
            <p>
              <strong>{data.concepts.length}</strong> concepts learned
            </p>
            <p>
              <strong>{percent(average)}</strong> average retention (estimate)
            </p>
            <p>
              <strong>
                {recallSuccess === null ? "—" : percent(recallSuccess)}
              </strong>{" "}
              recall success, last 30 days
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
