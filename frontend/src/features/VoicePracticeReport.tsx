import {
  VOICE_CATEGORIES,
  voiceAnswerIsCorrect,
  voiceSessionSummary,
  type VoicePracticeSession,
} from "../../../shared/voice";
import { percent } from "./common";
export function VoicePracticeReport({
  session,
}: {
  session: VoicePracticeSession;
}) {
  const summary = voiceSessionSummary(session);
  return (
    <article
      className="voice-practice-report"
      aria-label={`${VOICE_CATEGORIES.find((c) => c.id === session.category)?.label ?? session.category} practice result`}
    >
      <div className="voice-report-heading">
        <div>
          <h3>
            {VOICE_CATEGORIES.find((c) => c.id === session.category)?.label ??
              session.category}
          </h3>
          <p>
            {session.courseName} ·{" "}
            {new Date(session.startedAt).toLocaleString()}
          </p>
          <span className="voice-session-status">
            {session.status === "completed"
              ? "Completed"
              : session.status === "ended"
                ? "Ended early"
                : "In progress"}
          </span>
        </div>
        <strong className="voice-report-score">
          {summary.assessed ? percent(summary.score) : "Not assessed"}
        </strong>
      </div>
      {session.feedback && <p>{session.feedback}</p>}
      <p>
        {summary.correct} of {summary.assessed} assessed topics answered
        correctly · {summary.assessed} of {summary.planned} selected topics
        covered
      </p>
      <p className="help-text">
        The percentage is the average of the latest assessed answer for each
        topic. Earlier retries do not inflate this score.
      </p>
      {session.topics.length > 0 ? (
        <div className="voice-report-topics">
          {session.topics.map((topic) => (
            <details key={topic.conceptId}>
              <summary>
                <span>{topic.label}</span>
                <strong>{percent(topic.assessment.score)}</strong>
                <span>
                  {voiceAnswerIsCorrect(topic.assessment)
                    ? "Correct"
                    : "Needs practice"}
                </span>
              </summary>
              <p>{topic.question}</p>
              <p>{topic.assessment.feedback}</p>
              <p>
                <strong>Ideas covered:</strong>{" "}
                {topic.assessment.covered.join(" · ") ||
                  "No source-backed ideas identified yet."}
              </p>
              {!!topic.assessment.missing.length && (
                <p>
                  <strong>Ideas to revisit:</strong>{" "}
                  {topic.assessment.missing.join(" · ")}
                </p>
              )}
              {!!topic.assessment.misconceptions.length && (
                <p>
                  <strong>Misconceptions:</strong>{" "}
                  {topic.assessment.misconceptions.join(" · ")}
                </p>
              )}
              <p className="help-text">
                {topic.attempts} {topic.attempts === 1 ? "attempt" : "attempts"}
                {topic.assessment.assistanceUsed ? " · Assisted practice" : ""}
              </p>
            </details>
          ))}
        </div>
      ) : (
        <p>No answers have been evaluated yet.</p>
      )}
    </article>
  );
}
