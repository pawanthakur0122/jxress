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
  const counts = dailyCounts(data.reviews.map((r) => r.at)),
    streak = streakSummary(counts),
    weeks = recentWeeks(counts, 16),
    activeRecent = weeks.flat().filter((d) => d && d.count > 0).length;
  const forecast = dueForecast(
    data.concepts.map((c) => c.nextReview),
    7,
  );
  const forecastMax = Math.max(1, ...forecast.map((d) => d.count));
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const courses = data.courses
    .map((course) => {
      const nodes = data.concepts.filter((c) => c.courseId === course.id);
      return {
        course,
        count: nodes.length,
        due: nodes.filter((c) => Date.parse(c.nextReview) <= +endOfToday)
          .length,
        average: nodes.length
          ? nodes.reduce((s, c) => s + c.retention, 0) / nodes.length
          : 0,
      };
    })
    .filter((c) => c.count > 0)
    .sort((a, b) => a.average - b.average);
  const todayLabel = new Date().toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  return (
    <div className="feature-page dashboard reference-dashboard">
      <p className="recall-section-index home-date">{todayLabel}</p>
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
      <dl className="home-stats" aria-label="Your memory">
        <div>
          <dt>Concepts learned</dt>
          <dd className="home-stat-value">{data.concepts.length}</dd>
          <dd className="home-stat-note">
            across {data.courses.length} course
            {data.courses.length === 1 ? "" : "s"}
          </dd>
        </div>
        <div>
          <dt>Average retention</dt>
          <dd className="home-stat-value">{percent(average)}</dd>
          <dd className="home-stat-note">estimate for today</dd>
        </div>
        <div>
          <dt>Recall success</dt>
          <dd className="home-stat-value">
            {recallSuccess === null ? "—" : percent(recallSuccess)}
          </dd>
          <dd className="home-stat-note">
            {observed.length
              ? `${observed.length} unaided · last 30 days`
              : "none unaided in 30 days"}
          </dd>
        </div>
        <div>
          <dt>Current streak</dt>
          <dd className="home-stat-value">
            {streak.current}
            <span className="home-stat-unit">
              {streak.current === 1 ? " day" : " days"}
            </span>
          </dd>
          <dd className="home-stat-note">
            {streak.activeToday
              ? "reviewed today"
              : streak.current
                ? "review today to keep it"
                : `best ${streak.maxStreak} day${streak.maxStreak === 1 ? "" : "s"}`}
          </dd>
        </div>
      </dl>
      <div className="dashboard-columns">
        <section className="review-queue" aria-labelledby="home-today">
          <h2 className="home-label" id="home-today">
            Today’s review
          </h2>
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
          <section className="home-forecast">
            <h2>Next 7 days</h2>
            <div
              className="forecast-bars"
              role="img"
              aria-label={`Concepts due: ${forecast.map((d) => `${d.label} ${d.count}`).join(", ")}`}
            >
              {forecast.map((d) => (
                <div key={d.key} className="forecast-day">
                  <span className="forecast-count">{d.count || ""}</span>
                  <span className="forecast-track">
                    <span
                      className={`forecast-bar${d.count ? "" : " is-empty"}`}
                      style={{ height: `${(d.count / forecastMax) * 100}%` }}
                    />
                  </span>
                  <span className="forecast-label">{d.label}</span>
                </div>
              ))}
            </div>
          </section>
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
        </aside>
      </div>
      <div className="home-lower">
        <section className="home-courses" aria-labelledby="home-courses">
          <div className="home-label-row">
            <h2 className="home-label" id="home-courses">
              Courses
            </h2>
            <Link to="/app/map">Open map</Link>
          </div>
          {courses.map(({ course, count, due, average: avg }) => (
            <Link
              key={course.id}
              className="home-course"
              to={`/app/map?course=${course.id}`}
            >
              <span className="home-course-name">
                <strong>{course.name}</strong>
                <small>
                  {count} concept{count === 1 ? "" : "s"}
                  {due ? ` · ${due} due` : ""}
                </small>
              </span>
              <span className="home-course-meter" aria-hidden="true">
                <span
                  className={memoryStatus(avg)}
                  style={{ width: `${Math.max(avg * 100, 2)}%` }}
                />
              </span>
              <span className="home-course-value">{percent(avg)}</span>
            </Link>
          ))}
        </section>
        <section className="home-activity" aria-labelledby="home-activity">
          <div className="home-label-row">
            <h2 className="home-label" id="home-activity">
              Last 16 weeks
            </h2>
            <Link to="/app/progress">Progress</Link>
          </div>
          <div
            className="home-activity-grid"
            role="img"
            aria-label={`Reviewed on ${activeRecent} of the last 16 weeks’ days. Longest streak this year ${streak.maxStreak} days.`}
          >
            {weeks.map((week, w) => (
              <span className="streak-week" key={w}>
                {week.map((day, d) =>
                  day ? (
                    <span
                      key={d}
                      className={`streak-day${day.today ? " is-today" : ""}`}
                      data-level={activityLevel(day.count)}
                      title={`${day.count} review${day.count === 1 ? "" : "s"} on ${day.date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`}
                    />
                  ) : (
                    <span key={d} className="streak-day is-empty" />
                  ),
                )}
              </span>
            ))}
          </div>
          <p className="home-activity-note">
            <strong>{activeRecent}</strong> active days · best streak{" "}
            <strong>{streak.maxStreak}</strong>
          </p>
        </section>
      </div>
    </div>
  );
}

interface RecentDay {
  date: Date;
  count: number;
  today: boolean;
}

/** The last `count` calendar weeks (Sunday first) ending this week; future days are null. */
function recentWeeks(
  counts: Map<string, number>,
  count: number,
  now = new Date(),
): (RecentDay | null)[][] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()),
    start = new Date(today);
  start.setDate(today.getDate() - today.getDay() - (count - 1) * 7);
  return Array.from({ length: count }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const date = new Date(start);
      date.setDate(start.getDate() + w * 7 + d);
      if (date > today) return null;
      return {
        date,
        count: counts.get(dayKey(date)) ?? 0,
        today: date.getTime() === today.getTime(),
      };
    }),
  );
}

/** Concepts falling due on each of the next `days` days; today includes anything overdue. */
function dueForecast(dueDates: string[], days: number, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(today);
    day.setDate(today.getDate() + i);
    const next = new Date(day);
    next.setDate(day.getDate() + 1);
    return {
      key: dayKey(day),
      label:
        i === 0
          ? "Today"
          : day.toLocaleDateString(undefined, { weekday: "short" }),
      count: dueDates.filter((at) => {
        const t = Date.parse(at);
        return (i === 0 || t >= +day) && t < +next;
      }).length,
    };
  });
}
