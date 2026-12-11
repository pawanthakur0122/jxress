import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { assess, plan, type Assessment } from "../../../shared/intelligence";
import { commitReview, mutate, useWorkspace } from "../local/store";
import type { ReviewMethod } from "../local/types";
import { useSpeech } from "../voice/speech";
import { EmptyState, LoadState, percent } from "./common";
import { InterfaceIcon } from "../components/InterfaceIcon";
import { enhancedAssessment } from "../local/enhanced";
type ActiveMethod = Exclude<ReviewMethod, "self-review">;
const METHODS: ActiveMethod[] = [
  "typed-recall",
  "voice-recall",
  "teach-back",
  "viva",
  "interview",
  "quiz",
];
export function Review({
  initialMethod = "typed-recall",
}: {
  initialMethod?: ActiveMethod;
}) {
  const { data, error } = useWorkspace(),
    [params] = useSearchParams(),
    [ids, setIds] = useState<string[] | null>(null),
    [index, setIndex] = useState(0),
    [answer, setAnswer] = useState(""),
    [result, setResult] = useState<Assessment | null>(null),
    [hints, setHints] = useState(0),
    [revealed, setRevealed] = useState(false),
    [method, setMethod] = useState<ActiveMethod>(
      METHODS.includes(params.get("method") as ActiveMethod)
        ? (params.get("method") as ActiveMethod)
        : initialMethod,
    ),
    [selfScore, setSelfScore] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [consent, setConsent] = useState(false),
    [paused, setPaused] = useState(false),
    [finished, setFinished] = useState(false),
    [completed, setCompleted] = useState<
      { id: string; score: number; duration: number }[]
    >([]),
    [showGrade, setShowGrade] = useState(false),
    [showSpeech, setShowSpeech] = useState(false),
    [quizIndex, setQuizIndex] = useState<number | null>(null);
  const submission = useRef(crypto.randomUUID()),
    started = useRef(Date.now()),
    locked = useRef(false),
    live = useRef(true),
    abort = useRef<AbortController | null>(null),
    pauseAt = useRef(0);
  const speech = useSpeech(
    (t) => setAnswer((s) => (s + " " + t).trim()),
    data?.preferences.language,
    data?.preferences.playbackRate,
  );
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      abort.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!data || ids) return;
    const requested = params.get("concept");
    const hits: Record<string, number> = {};
    for (const q of data.questions)
      if (q.confirmed && q.conceptId)
        hits[q.conceptId] = (hits[q.conceptId] ?? 0) + 1;
    setIds(
      requested && data.concepts.some((c) => c.id === requested)
        ? [requested]
        : plan(
            data.concepts.filter(
              (c) =>
                Date.parse(data.deferrals?.[c.id] ?? "1970-01-01") <=
                  Date.now() &&
                (!params.get("exam") ||
                  data.exams
                    .find((e) => e.id === params.get("exam"))
                    ?.courseIds.includes(c.courseId)),
            ),
            data.exams,
            hits,
            Number(params.get("minutes")) || data.preferences.dailyMinutes,
          ).map((i) => i.concept.id),
    );
  }, [data, ids, params]);
  const concept = data?.concepts.find((c) => c.id === ids?.[index]);
  const quiz = useMemo(() => {
    if (!concept || !data) return [];
    const correct = concept.keyIdeas[0] ?? concept.description;
    const distractors = data.concepts
      .filter((c) => c.id !== concept.id)
      .map((c) => c.keyIdeas[0] ?? c.description)
      .filter((t) => t !== correct)
      .slice(0, 3);
    if (distractors.length < 3) return [];
    const options = [
      { text: correct, correct: true },
      ...distractors.map((text) => ({ text, correct: false })),
    ];
    const offset = concept.label.length % 4;
    return options.slice(offset).concat(options.slice(0, offset));
  }, [concept, data]);
  if (!data || !ids) return <LoadState error={error} />;
  if (!data.concepts.length)
    return (
      <EmptyState
        title="Something to remember first."
        description="Add your notes, confirm your concepts, then come back for active recall."
        to="/app/upload"
        action="Add notes"
      />
    );
  const finish = () => {
    abort.current?.abort();
    speech.stop();
    setFinished(true);
  };
  const advance = () => {
    speech.stop();
    if (index + 1 >= ids.length) {
      setFinished(true);
      return;
    }
    setIndex((i) => i + 1);
    setAnswer("");
    setHints(0);
    setRevealed(false);
    setResult(null);
    setMessage("");
    setSelfScore("");
    setShowGrade(false);
    setQuizIndex(null);
    started.current = Date.now();
    submission.current = crypto.randomUUID();
  };
  const evaluate = async () => {
    if (!concept) return;
    speech.stop();
    setBusy(true);
    setMessage("");
    abort.current = new AbortController();
    try {
      if (method === "quiz" && quiz.length) {
        const correct = quiz[quizIndex ?? -1]?.correct ?? false;
        setResult({
          ...assess(
            correct ? concept.keyIdeas.join(" ") : "",
            concept.keyIdeas,
            concept.label,
          ),
          score: correct ? 1 : 0,
          feedback:
            "Source-backed multiple-choice check. Choosing a statement gives weaker evidence than explaining it independently.",
          evidenceConfidence: 0.45,
        });
      } else if (data.preferences.provider === "enhanced") {
        const response = await enhancedAssessment(
          answer,
          concept,
          abort.current.signal,
        );
        if (live.current) {
          setResult(response.result);
          setMessage(response.notice);
        }
      } else
        setResult(
          assess(
            answer,
            concept.keyIdeas.length ? concept.keyIdeas : [concept.description],
            concept.label,
          ),
        );
    } catch (e) {
      if (live.current) setMessage((e as Error).message);
    } finally {
      if (live.current) setBusy(false);
    }
  };
  const save = async () => {
    if (!concept || !result || locked.current) return;
    locked.current = true;
    setBusy(true);
    setMessage("");
    try {
      const duration = Math.round((Date.now() - started.current) / 1000),
        score = selfScore === "" ? result.score : Number(selfScore);
      await commitReview({
        id: submission.current,
        conceptId: concept.id,
        method,
        result,
        answer:
          method === "quiz" ? (quiz[quizIndex ?? -1]?.text ?? answer) : answer,
        hints,
        revealed,
        duration,
        selfScore: selfScore === "" ? undefined : score,
      });
      if (live.current) {
        setCompleted((list) => [...list, { id: concept.id, score, duration }]);
        advance();
      }
    } catch (e) {
      if (live.current) setMessage((e as Error).message);
    } finally {
      locked.current = false;
      if (live.current) setBusy(false);
    }
  };
  if (finished || !concept)
    return (
      <div className="feature-page review-complete">
        <p className="recall-section-index">SESSION COMPLETE</p>
        <h1>A little more remembered.</h1>
        <p className="lede">
          {completed.length} committed reviews ·{" "}
          {completed.filter((c) => c.score >= 0.7).length} successful attempts ·{" "}
          {Math.ceil(completed.reduce((s, c) => s + c.duration, 0) / 60)}{" "}
          minutes spent
        </p>
        {completed.map((c, i) => (
          <div className="queue-item" key={i}>
            <span>{data.concepts.find((n) => n.id === c.id)?.label}</span>
            <span>
              {percent(c.score)}{" "}
              {c.score < 0.7 ? "· Practice again" : "· Reviewed"}
            </span>
          </div>
        ))}
        <p className="help-text">
          Skipped concepts did not change memory state. Assessments are
          evidence, not guarantees of later recall. The queue will adapt to your
          saved reviews.
        </p>
        <div className="btn-row">
          <Link className="btn btn-primary" to="/app/map">
            See your map
          </Link>
          <Link className="btn" to="/app/home">
            Back home
          </Link>
          <Link className="btn" to="/app/progress">
            View progress
          </Link>
        </div>
      </div>
    );
  const question =
    method === "interview"
      ? `Apply ${concept.label} to a practical system. Explain the trade-offs and one failure case.`
      : method === "viva"
        ? `Explain ${concept.label}. What would happen if its key conditions were changed?`
        : method === "teach-back"
          ? `Teach ${concept.label} to someone who missed the lecture. Explain why it works.`
          : method === "quiz" && quiz.length
            ? `Which statement is supported by your notes about ${concept.label}?`
            : `Without looking at your notes, explain ${concept.label} and its key ideas.`;
  const voice = method === "voice-recall";
  const methodNames = {
    "typed-recall": "Free recall",
    "voice-recall": "Echo",
    "teach-back": "Teach-back",
    viva: "Viva",
    interview: "Interview",
    quiz: "Quiz",
  };
  const togglePause = () => {
    if (!paused) {
      speech.pause();
      pauseAt.current = Date.now();
    } else started.current += Date.now() - pauseAt.current;
    setPaused(!paused);
  };
  return (
    <div
      className={
        "feature-page review-workspace" + (voice ? " echo-workspace" : "")
      }
    >
      <div className="recall-session-top">
        <div>
          <select
            aria-label="Review method"
            value={method}
            disabled={busy || !!result}
            onChange={(e) => {
              speech.stop();
              setMethod(e.target.value as ActiveMethod);
              setQuizIndex(null);
            }}
          >
            {METHODS.map((m) => (
              <option key={m} value={m}>
                {methodNames[m]}
              </option>
            ))}
          </select>
          <span>
            {" "}
            · {index + 1} of {ids.length}
          </span>
        </div>
        <button
          className="text-button"
          onClick={finish}
          aria-label="End session"
        >
          End
        </button>
      </div>
      <progress max={ids.length} value={index} aria-label="Session progress" />
      {paused ? (
        <div className="empty-state">
          <h2>Take your time.</h2>
          <p>Your answer stays here.</p>
          <button className="btn" onClick={togglePause}>
            Resume session
          </button>
        </div>
      ) : (
        <section className="recall-session">
          <h1 className="recall-question">{question}</h1>
          {voice && (
            <button
              className="text-button echo-replay"
              onClick={() => speech.speak(question)}
            >
              <InterfaceIcon name="sound" size={15} /> Replay question
            </button>
          )}
          {method === "quiz" && quiz.length ? (
            <fieldset className="quiz-options">
              <legend className="sr-only">
                Choose the supported statement
              </legend>
              {quiz.map((o, i) => (
                <label
                  key={i}
                  className={
                    "quiz-choice" + (quizIndex === i ? " selected" : "")
                  }
                >
                  <input
                    type="radio"
                    name="recall-option"
                    checked={quizIndex === i}
                    onChange={() => setQuizIndex(i)}
                    disabled={busy || !!result}
                  />
                  {o.text}
                </label>
              ))}
            </fieldset>
          ) : (
            <>
              {voice && speech.state === "listening" && (
                <canvas
                  className="voice-wave"
                  width={600}
                  height={90}
                  ref={speech.canvas}
                  aria-label="Live microphone amplitude"
                />
              )}
              <textarea
                className={voice ? "echo-transcript" : "recall-answer"}
                aria-label="Your answer or corrected transcript"
                disabled={busy}
                rows={voice ? 4 : 6}
                value={answer}
                maxLength={20000}
                onChange={(e) => {
                  setAnswer(e.target.value);
                  setResult(null);
                }}
                placeholder={
                  voice
                    ? "Your words will appear here. You can also type."
                    : "Explain it in your own words…"
                }
              />
              {speech.interim && (
                <p className="help-text" aria-live="polite">
                  {speech.interim}
                </p>
              )}
            </>
          )}
          {hints > 0 && (
            <p className="hint-box">
              {hints === 1
                ? `Consider: ${concept.keyIdeas[0]?.split(/\s+/).slice(0, 5).join(" ") ?? concept.label}`
                : (concept.keyIdeas[0] ?? concept.description)}
            </p>
          )}
          {revealed && <blockquote>{concept.description}</blockquote>}
          {
            <div className={voice ? "echo-actions" : "recall-answer-actions"}>
              {voice ? (
                <button
                  className="btn btn-quiet"
                  aria-label="Request hint"
                  disabled={busy || !!result || hints >= 2}
                  onClick={() => {
                    speech.stop();
                    setHints((h) => h + 1);
                  }}
                >
                  <InterfaceIcon name="hint" />
                </button>
              ) : (
                <button
                  className="btn btn-quiet"
                  onClick={() => setShowSpeech(!showSpeech)}
                >
                  <InterfaceIcon name="mic" size={16} /> Speak
                </button>
              )}
              {!voice && (
                <button
                  className="btn btn-quiet"
                  aria-label="Request hint"
                  disabled={busy || !!result || hints >= 2}
                  onClick={() => {
                    speech.stop();
                    setHints((h) => h + 1);
                  }}
                >
                  <InterfaceIcon name="hint" size={16} /> Hint
                </button>
              )}
              <button
                className={
                  voice ? "btn btn-primary echo-done" : "btn btn-primary"
                }
                aria-label={
                  voice && answer.trim().length < 3
                    ? "Start voice recall"
                    : "Assess my answer"
                }
                disabled={
                  busy ||
                  (!voice &&
                    (method === "quiz" && quiz.length
                      ? quizIndex === null
                      : answer.trim().length < 3))
                }
                onClick={() => {
                  if (voice && answer.trim().length < 3) {
                    if (consent) void speech.start(true);
                    else setShowSpeech(true);
                  } else void evaluate();
                }}
              >
                {busy
                  ? "Checking…"
                  : voice
                    ? answer.trim().length < 3
                      ? "Start"
                      : "Done"
                    : "Check"}
              </button>
              {voice && (
                <button
                  className="btn btn-quiet"
                  aria-label="Type instead"
                  onClick={() => {
                    speech.stop();
                    document
                      .querySelector<HTMLTextAreaElement>(".echo-transcript")
                      ?.focus();
                  }}
                >
                  <InterfaceIcon name="keyboard" />
                </button>
              )}
            </div>
          }
          {voice && (
            <p className="echo-state">
              <span
                className={speech.state === "listening" ? "listening-dot" : ""}
              />
              {speech.state === "listening"
                ? "Listening… take your time."
                : "Start the microphone when you’re ready."}
            </p>
          )}
          {(showSpeech || voice) && (
            <details className="review-privacy" open={showSpeech}>
              <summary>Microphone & speech controls</summary>
              <label className="check-line">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                Allow browser speech processing. Audio may go to your browser’s
                speech provider. No recording is retained.
              </label>
              <div className="btn-row">
                <button
                  className="btn"
                  disabled={!!result || speech.state === "listening"}
                  onClick={() => void speech.start(consent)}
                >
                  Start microphone
                </button>
                <button className="btn" onClick={speech.stop}>
                  Stop microphone / type
                </button>
                <span role="status">{speech.state}</span>
              </div>
              {!voice && speech.state === "listening" && (
                <canvas
                  className="voice-wave"
                  width={420}
                  height={42}
                  ref={speech.canvas}
                  aria-label="Live microphone amplitude"
                />
              )}
            </details>
          )}
          {speech.error && (
            <p className="note note-info" role="status">
              {speech.error}
            </p>
          )}
          {result && (
            <section
              className="assessment-feedback"
              aria-label="Assessment feedback"
            >
              <div className="assessment-heading">
                <strong>{percent(result.score)}</strong>
                <span>
                  {result.method === "deterministic"
                    ? "Approximate · rubric match"
                    : "Structured assessment"}
                </span>
              </div>
              <div className="assessment-ideas">
                {result.covered.map((t) => (
                  <span className="covered" key={t}>
                    ✓ {t}
                  </span>
                ))}
                {result.missing.map((t) => (
                  <span className="missing" key={t}>
                    ✗ {t}
                  </span>
                ))}
              </div>
              <p className="assessment-followup">{result.followUp}</p>
              <div className="btn-row">
                <button
                  className="btn btn-primary"
                  aria-label="Save review and continue"
                  disabled={busy}
                  onClick={() => void save()}
                >
                  Save & next
                </button>
                <button
                  className="btn btn-quiet"
                  onClick={() => setShowGrade(!showGrade)}
                >
                  Score it myself
                </button>
              </div>
              {showGrade && (
                <label className="field">
                  Correct the approximate assessment if needed
                  <select
                    aria-label="Correct the approximate assessment if needed"
                    value={selfScore}
                    onChange={(e) => setSelfScore(e.target.value)}
                  >
                    <option value="">Use the assessment above</option>
                    <option value="1">
                      I independently recalled the key ideas
                    </option>
                    <option value="0.5">I recalled some key ideas</option>
                    <option value="0">I could not recall them</option>
                  </select>
                </label>
              )}
              <details>
                <summary>Assessment details</summary>
                <p>{result.feedback}</p>
                {result.misconceptions.map((t) => (
                  <p key={t}>{t}</p>
                ))}
                <p className="help-text">
                  {revealed
                    ? "Notes were revealed; this will be recorded as assisted practice."
                    : hints
                      ? `${hints} hints used; the memory update will be conservative.`
                      : "Independent recall gets stronger evidence weight."}{" "}
                  Nothing changes until you save.
                </p>
                <button
                  className="text-button"
                  onClick={() => {
                    setResult(null);
                    setRevealed(true);
                  }}
                >
                  Revise my answer with notes
                </button>
              </details>
            </section>
          )}
          <details className="session-options">
            <summary>Session options</summary>
            <div className="btn-row">
              <button className="btn btn-small" onClick={togglePause}>
                Pause session
              </button>
              <button
                className="btn btn-small"
                onClick={() => speech.speak(question)}
              >
                Read question aloud
              </button>
              <button
                className="btn btn-small"
                disabled={busy}
                onClick={() => {
                  speech.stop();
                  setRevealed(true);
                }}
              >
                Reveal notes
              </button>
              <button
                className="btn btn-small"
                disabled={busy}
                onClick={() =>
                  void mutate((w) => {
                    w.deferrals ??= {};
                    w.deferrals[concept.id] = new Date(
                      Date.now() + 60 * 60_000,
                    ).toISOString();
                  })
                    .then(advance)
                    .catch((e) => setMessage(e.message))
                }
              >
                Skip concept
              </button>
            </div>
          </details>
          {voice && (
            <p className="help-text echo-disclaimer">
              Audio is not stored. The transcript is yours to edit before
              checking.
            </p>
          )}
          {message && (
            <p className="note note-info" role="status">
              {message}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
