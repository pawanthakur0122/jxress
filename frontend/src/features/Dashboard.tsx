import { Link } from "react-router-dom";
import { useState } from "react";
import { plan } from "../../../shared/intelligence";
import { DAY } from "../../../shared/memory";
import { useWorkspace } from "../local/store";
import { EmptyState, LoadState } from "./common";
import { InterfaceIcon } from "../components/InterfaceIcon";
import { shortCourse } from "./presentation";
import { mutate } from "../local/store";
export function Dashboard() {
  const { data, error } = useWorkspace(),
    [saving, setSaving] = useState(""),
    [sessionMinutes, setSessionMinutes] = useState<number | null>(null);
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
        description="Add your notes to start learning and practising."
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
  const queue = plan(available, data.exams, hits, 240).slice(0, 3);
  const totalMinutes = queue.reduce((sum, item) => sum + item.minutes, 0);
  const exam = data.exams
    .filter((e) => Date.parse(e.date) > Date.now())
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))[0];
  const days = exam ? Math.ceil((Date.parse(exam.date) - Date.now()) / DAY) : 0;
  const focusMinutes = sessionMinutes ?? Math.max(totalMinutes, 3);
  return (
    <div className="feature-page dashboard reference-dashboard home-minimal">
      <header className="home-welcome">
        <div>
          <p className="recall-section-index">YOUR STUDY SPACE</p>
          <h1>A little more clarity, every day.</h1>
        </div>
        {exam && (
          <Link className="home-exam-pill" to="/app/exams">
            <InterfaceIcon name="exams" size={16} />
            <span>
              {exam.title}
              <small>
                {days} day{days === 1 ? "" : "s"} away
              </small>
            </span>
            <InterfaceIcon name="chevron" size={14} />
          </Link>
        )}
      </header>
      <section className="home-focus" aria-labelledby="home-focus-title">
        <div className="home-focus-copy">
          <span className="home-focus-label">
            <span aria-hidden="true" />
            TODAY’S FOCUS
          </span>
          <h2 id="home-focus-title">
            {queue.length ? "Ready when you are." : "A fresh start awaits."}
          </h2>
          <p>
            {queue.length
              ? `${queue.length} topics to revisit. One small step forward.`
              : "Explore your notes or learn something new."}
          </p>
          <div
            className="home-session-length"
            role="group"
            aria-label="Review duration"
          >
            {[...new Set([Math.max(totalMinutes, 3), 5, 10, 20])]
              .sort((a, b) => a - b)
              .map((n) => (
                <button
                  type="button"
                  key={n}
                  aria-pressed={focusMinutes === n}
                  onClick={() => setSessionMinutes(n)}
                >
                  {n} min
                </button>
              ))}
          </div>
          <Link
            className="btn btn-primary home-start"
            to={`/app/review?minutes=${focusMinutes}`}
          >
            <InterfaceIcon name="play" size={15} />
            Start review
            <InterfaceIcon name="arrow" size={16} />
          </Link>
        </div>
        <div className="home-focus-visual" aria-hidden="true">
          <div className="home-focus-orbit">
            <div className="home-focus-clock">
              <span>{focusMinutes}</span>
              <small>minutes of focus</small>
            </div>
          </div>
        </div>
      </section>
      <div className="dashboard-columns">
        <section className="review-queue" aria-label="Today’s review">
          <div className="home-queue-heading">
            <h2>Up next</h2>
            <Link to="/app/library">
              View library <span aria-hidden="true">↗</span>
            </Link>
          </div>
          {queue.map(({ concept, minutes: duration }, index) => {
            const course = data.courses.find((c) => c.id === concept.courseId);
            return (
              <Link
                className="queue-item reference-review-row"
                key={concept.id}
                to={`/app/review?concept=${concept.id}`}
                aria-label={`Review ${concept.label}, ${duration} minutes`}
              >
                <span className="home-topic-number" aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="reference-review-copy">
                  <strong>{concept.label}</strong>
                  <small>{shortCourse(course?.name ?? "")}</small>
                </span>
                <span className="reference-review-value">{duration} min</span>
                <InterfaceIcon name="arrow" size={16} />
              </Link>
            );
          })}
          {!queue.length && (
            <p className="empty-copy">
              Nothing due right now. Explore your library or add new notes.
            </p>
          )}
        </section>
      </div>
      <footer className="home-study-footer">
        <Link to="/app/voice">
          <span className="home-shortcut-icon">
            <InterfaceIcon name="mic" size={19} />
          </span>
          <span>
            Practise aloud<small>Talk it through.</small>
          </span>
          <InterfaceIcon name="arrow" size={16} />
        </Link>
        <Link to="/app/upload">
          <span className="home-shortcut-icon">
            <InterfaceIcon name="plus" size={19} />
          </span>
          <span>
            Add study material<small>Make room for a new idea.</small>
          </span>
          <InterfaceIcon name="arrow" size={16} />
        </Link>
      </footer>
    </div>
  );
}
