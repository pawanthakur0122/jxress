import { useState } from "react";
import { Link } from "react-router-dom";
import { useWorkspace } from "../local/store";
import type { Workspace } from "../local/types";
import { EmptyState, LoadState, percent } from "./common";
import { memoryStatus, shortCourse } from "./presentation";
import { StreakCalendar } from "./StreakCalendar";
import { dailyCounts, streakSummary } from "../lib/streak";

const WEAK_SHOWN = 3;

/** Each course's weakest concepts, closest to being forgotten, with a test and a revision. */
function ConceptsToRevise({ data }: { data: Workspace }) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const target = data.preferences.target;
  return (
    <section className="progress-weak" aria-labelledby="progress-weak-title">
      <div className="progress-weak-head">
        <h2 id="progress-weak-title">Concepts to revise</h2>
        <p>The weakest concepts in each course, closest to being forgotten.</p>
      </div>
      {data.courses.map((course) => {
        const all = data.concepts.filter((c) => c.courseId === course.id),
          weak = all
            .filter((c) => c.retention < target)
            .sort((a, b) => a.retention - b.retention),
          open = expanded[course.id],
          shown = open ? weak : weak.slice(0, WEAK_SHOWN);
        return (
          <article className="progress-card weak-course" key={course.id}>
            <header className="weak-course-head">
              <h3>{course.name}</h3>
              <span>
                {weak.length
                  ? `${weak.length} of ${all.length} below your ${percent(target)} target`
                  : `${all.length} ${all.length === 1 ? "concept" : "concepts"}`}
              </span>
            </header>
            {!all.length ? (
              <p className="weak-empty">No concepts in this course yet.</p>
            ) : !weak.length ? (
              <p className="weak-empty">
                Nothing here is close to being forgotten.
              </p>
            ) : (
              <ul className="weak-list">
                {shown.map((c) => (
                  <li className="weak-row" key={c.id}>
                    <span
                      className="weak-dot"
                      data-status={memoryStatus(c.retention)}
                      aria-hidden="true"
                    />
                    <span className="weak-name">
                      <strong>{c.label}</strong>
                      <small>{percent(c.retention)} estimated retention</small>
                    </span>
                    <span className="weak-actions">
                      <Link
                        className="btn btn-small"
                        to={`/app/review?concept=${encodeURIComponent(c.id)}&method=quiz`}
                        aria-label={`Test the concept: ${c.label}`}
                      >
                        Test the concept
                      </Link>
                      <Link
                        className="btn btn-small btn-primary"
                        to={`/app/review?concept=${encodeURIComponent(c.id)}&method=voice-recall`}
                        aria-label={`Revise the concept: ${c.label}`}
                      >
                        Revise the concept
                      </Link>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {weak.length > WEAK_SHOWN && (
              <button
                className="text-button weak-more"
                aria-expanded={!!open}
                onClick={() =>
                  setExpanded((e) => ({ ...e, [course.id]: !open }))
                }
              >
                {open ? "Show fewer" : `Show ${weak.length - WEAK_SHOWN} more`}
              </button>
            )}
          </article>
        );
      })}
    </section>
  );
}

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
    independent = assessed.filter((r) => r.hints === 0 && !r.revealed);
  // Summary tiles: today's streak, concepts revised at least once, and what is due now.
  const streak = streakSummary(
      dailyCounts(data.reviews.map((r) => r.at)),
    ).current,
    existing = new Set(data.concepts.map((c) => c.id)),
    revised = new Set(
      data.reviews.map((r) => r.conceptId).filter((id) => existing.has(id)),
    ).size,
    pending = data.concepts.filter(
      (c) => c.retention < data.preferences.target,
    ).length;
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
          <p className="lede">Your streak, recall and what to revise next</p>
        </div>
      </header>
      <div className="progress-metrics" aria-label="Summary">
        <div data-metric="streak">
          <strong>
            {streak} {streak === 1 ? "day" : "days"}
          </strong>
          <span>current streak</span>
        </div>
        <div data-metric="revised">
          <strong>
            {revised}
            <small> / {data.concepts.length}</small>
          </strong>
          <span>concepts revised so far</span>
        </div>
        <div data-metric="pending">
          <strong>{pending}</strong>
          <span>
            pending {pending === 1 ? "revision" : "revisions"}
            {pending > 0 && (
              <>
                {" · "}
                <Link to="/app/review">Start now</Link>
              </>
            )}
          </span>
        </div>
      </div>
      <StreakCalendar times={data.reviews.map((r) => r.at)} />
      <div className="progress-charts">
        <section className="course-retention progress-card">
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
        <section className="progress-card">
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
      <ConceptsToRevise data={data} />
      <details className="progress-history progress-card">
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
