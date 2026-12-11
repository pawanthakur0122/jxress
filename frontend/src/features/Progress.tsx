import { VoicePracticeReport } from "./VoicePracticeReport";
import { Link } from "react-router-dom";
import { DAY } from "../../../shared/memory";
import { useWorkspace } from "../local/store";
import { EmptyState, LoadState, percent } from "./common";
import { memoryStatus, shortCourse } from "./presentation";
export function Progress() {
  const { data, error } = useWorkspace();
  if (!data) return <LoadState error={error} />;
  if (!data.concepts.length && !data.voiceSessions?.length)
    return (
      <EmptyState
        title="Progress starts with practice."
        description="Import what you’re learning, then record an independent recall attempt."
        to="/app/upload"
        action="Add notes"
      />
    );
  const assessed = data.reviews.filter((r) => r.method !== "self-review"),
    independent = assessed.filter((r) => r.hints === 0 && !r.revealed),
    success = independent.filter((r) => r.score >= 0.7).length,
    seconds = independent.reduce((s, r) => s + r.duration, 0);
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const end = Date.now() - (7 - i) * 7 * DAY,
      start = end - 7 * DAY;
    return {
      label: `W${i + 1}`,
      count: data.concepts.filter(
        (c) =>
          Date.parse(c.createdAt) >= start && Date.parse(c.createdAt) < end,
      ).length,
    };
  });
  const maximum = Math.max(1, ...weeks.map((w) => w.count));
  const calibration = Array.from({ length: 5 }, (_, i) => {
    const events = independent.filter(
      (r) => r.predicted >= i * 0.2 && r.predicted < (i + 1) * 0.2 + 0.00001,
    );
    return {
      count: events.length,
      x: events.length
        ? events.reduce((s, r) => s + r.predicted, 0) / events.length
        : 0,
      y: events.length
        ? events.reduce((s, r) => s + r.score, 0) / events.length
        : 0,
    };
  })
    .filter((b) => b.count > 0)
    .sort((a, b) => a.x - b.x);
  return (
    <div className="feature-page progress-feature">
      <header className="section-heading">
        <div>
          <h1>Progress</h1>
          <p className="lede">Last 8 weeks</p>
        </div>
      </header>
      <section
        className="voice-progress-section"
        aria-label="Voice Studio practice history"
      >
        <div className="section-heading">
          <div>
            <h2>Voice Studio practice</h2>
            <p className="help-text">
              Preparation categories, answer percentages and topics covered.
              Sessions update as answers are assessed.
            </p>
          </div>
          <Link className="btn" to="/app/voice">
            Start voice practice
          </Link>
        </div>
        {data.voiceSessions?.length ? (
          data.voiceSessions
            .slice()
            .reverse()
            .map((session) => (
              <VoicePracticeReport key={session.id} session={session} />
            ))
        ) : (
          <p className="empty-copy">
            Your Voice Studio sessions will appear here after you begin
            practice.
          </p>
        )}
      </section>
      <div className="progress-metrics">
        <div>
          <strong>
            {seconds ? (success / (seconds / 60)).toFixed(2) : "—"}
          </strong>
          <span>successful recalls per study minute</span>
        </div>
        <div>
          <strong>
            {independent.length ? percent(success / independent.length) : "—"}
          </strong>
          <span>recall success, no hints</span>
        </div>
        <div>
          <strong>
            {assessed.length
              ? (
                  assessed.reduce((s, r) => s + r.duration, 0) /
                  assessed.length /
                  60
                ).toFixed(1) + " min"
              : "—"}
          </strong>
          <span>average review</span>
        </div>
      </div>
      <div className="progress-charts">
        <section>
          <h2>Concepts learned per week</h2>
          <div
            className="activity-chart"
            role="img"
            aria-label={weeks
              .map((w) => `${w.label}: ${w.count} concepts`)
              .join("; ")}
          >
            {weeks.map((w) => (
              <div key={w.label} title={`${w.label}: ${w.count} concepts`}>
                <i
                  style={{
                    height: `${Math.max(2, (w.count / maximum) * 120)}px`,
                  }}
                />
                <small>{w.label}</small>
              </div>
            ))}
          </div>
        </section>
        <section>
          <h2>Predicted vs actual recall</h2>
          {independent.length >= 5 ? (
            <svg
              className="calibration-plot"
              viewBox="0 0 260 185"
              role="img"
              aria-label="Observed assessment means compared with their previous memory predictions"
            >
              <path
                d="M24 158 248 8"
                stroke="var(--border)"
                strokeDasharray="3 4"
                fill="none"
              />
              <text x="5" y="14">
                ↑ actual
              </text>
              <text x="188" y="178">
                predicted →
              </text>
              <path
                d={calibration
                  .map(
                    (b, i) =>
                      `${i ? "L" : "M"}${24 + b.x * 220} ${158 - b.y * 145}`,
                  )
                  .join(" ")}
                stroke="var(--accent)"
                fill="none"
                strokeWidth="1.5"
              />
              {calibration.map((b, i) => (
                <circle
                  key={i}
                  cx={24 + b.x * 220}
                  cy={158 - b.y * 145}
                  r="3"
                  fill="var(--accent)"
                >
                  <title>
                    {b.count} observations; predicted {percent(b.x)}, assessed{" "}
                    {percent(b.y)}
                  </title>
                </circle>
              ))}
            </svg>
          ) : (
            <p className="empty-copy">
              Complete five independent assessments to compare predictions with
              observed results.
            </p>
          )}
        </section>
      </div>
      <section className="course-retention">
        <h2>Estimated retention by course</h2>
        {data.courses.map((course) => {
          const nodes = data.concepts.filter((c) => c.courseId === course.id),
            average = nodes.length
              ? nodes.reduce((s, c) => s + c.retention, 0) / nodes.length
              : 0;
          const color = memoryStatus(average);
          return (
            <div className="course-retention-row" key={course.id}>
              <span>
                {shortCourse(course.name) === "Networks"
                  ? "Computer Networks"
                  : course.name === "Database Management Systems"
                    ? "DBMS"
                    : course.name}
              </span>
              <div
                className="course-retention-track"
                role="img"
                aria-label={`${percent(average)} estimated retention`}
              >
                <i
                  style={{
                    width: percent(average),
                    background:
                      color === "risk"
                        ? "var(--ret-0)"
                        : color === "declining" || color === "moderate"
                          ? "var(--ret-50)"
                          : "var(--ret-100)",
                  }}
                />
              </div>
              <span>{percent(average)}</span>
            </div>
          );
        })}
      </section>
      <details className="progress-history">
        <summary>Review history and assessment details</summary>
        <p className="help-text">
          Retention is predicted. Scores come from committed assessments,
          including approximate phrase checks and learner corrections. Neither
          is an exam guarantee.
        </p>
        <h2>Recent review history</h2>
        {data.reviews
          .slice()
          .reverse()
          .slice(0, 15)
          .map((r) => (
            <div className="queue-item" key={r.id}>
              <div>
                <h3>
                  {data.concepts.find((c) => c.id === r.conceptId)?.label ??
                    "Removed concept"}
                </h3>
                <p>
                  {r.method} · {r.evaluation} · {r.hints} hints ·{" "}
                  {r.revealed ? "notes revealed" : "no reveal"}
                </p>
                <small>{new Date(r.at).toLocaleString()}</small>
              </div>
              <span>{percent(r.score)}</span>
            </div>
          ))}
        <Link to="/app/review">Start a review</Link>
      </details>
    </div>
  );
}
