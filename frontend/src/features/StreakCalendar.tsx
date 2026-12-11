import { useEffect, useMemo, useRef, useState } from "react";
import { activeYears, dailyCounts, streakSummary } from "../lib/streak";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** GitHub/LeetCode-style activity calendar: every day with a review or test gets a green mark. */
export function StreakCalendar({ times }: { times: string[] }) {
  const counts = useMemo(() => dailyCounts(times), [times]),
    years = useMemo(() => activeYears(counts), [counts]),
    [range, setRange] = useState<"current" | number>("current"),
    summary = useMemo(() => streakSummary(counts, range), [counts, range]),
    scroller = useRef<HTMLDivElement>(null);
  // Narrow screens scroll the calendar; start at the most recent days.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = range === "current" ? el.scrollWidth : 0;
  }, [range, summary]);
  const thisYear = new Date().getFullYear();
  return (
    <section className="streak-card progress-card" aria-label="Review streak">
      <header className="streak-head">
        <h2>
          <strong>{summary.total}</strong>{" "}
          {summary.total === 1 ? "review" : "reviews"}{" "}
          {range === "current" ? "in the past one year" : `in ${range}`}
        </h2>
        <dl className="streak-stats">
          <div>
            <dt>Current streak:</dt>
            <dd>{plural(summary.current, "day")}</dd>
          </div>
          <div>
            <dt>Total active days:</dt>
            <dd>{summary.activeDays}</dd>
          </div>
          <div>
            <dt>Max streak:</dt>
            <dd>{summary.maxStreak}</dd>
          </div>
        </dl>
        <label className="streak-range">
          <span className="sr-only">Streak range</span>
          <select
            aria-label="Streak range"
            value={String(range)}
            onChange={(e) =>
              setRange(
                e.target.value === "current"
                  ? "current"
                  : Number(e.target.value),
              )
            }
          >
            <option value="current">Current</option>
            {[...new Set([thisYear, ...years])]
              .sort((a, b) => b - a)
              .map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
          </select>
        </label>
      </header>
      <div
        className="streak-scroll"
        ref={scroller}
        tabIndex={0}
        role="group"
        aria-label="Review calendar"
      >
        <div
          className="streak-months"
          role="img"
          aria-label={`${plural(summary.total, "review")} on ${plural(summary.activeDays, "day")}${range === "current" ? " in the past year" : ` in ${range}`}. Current streak ${plural(summary.current, "day")}, longest ${plural(summary.maxStreak, "day")}.`}
        >
          {summary.months.map((month) => (
            <div
              className="streak-month"
              key={month.label + month.weeks[0].find(Boolean)?.key}
            >
              <div className="streak-weeks">
                {month.weeks.map((week, w) => (
                  <div className="streak-week" key={w}>
                    {week.map((day, d) =>
                      day ? (
                        <span
                          key={d}
                          className={
                            "streak-day" + (day.today ? " is-today" : "")
                          }
                          data-level={day.level}
                          data-day={day.key}
                          title={`${day.count ? plural(day.count, "review") : "No reviews"} on ${day.date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`}
                        />
                      ) : (
                        <span key={d} className="streak-day is-empty" />
                      ),
                    )}
                  </div>
                ))}
              </div>
              <span className="streak-month-label">{month.label}</span>
            </div>
          ))}
        </div>
      </div>
      <footer className="streak-foot">
        <p>
          {summary.activeToday
            ? "You reviewed today. Your streak is safe."
            : summary.current
              ? "Review or test a concept today to keep your streak."
              : "Review or test a concept to start a streak."}
        </p>
        <span className="streak-legend" aria-hidden="true">
          Less
          {[0, 1, 2, 3, 4].map((l) => (
            <span key={l} className="streak-day" data-level={l} />
          ))}
          More
        </span>
      </footer>
    </section>
  );
}
