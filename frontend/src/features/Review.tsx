import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { assess, plan, type Assessment } from "../../../shared/intelligence";
import { commitReview, mutate, useWorkspace } from "../local/store";
import type { ReviewMethod } from "../local/types";
import { useSpeech } from "../voice/speech";
import { EmptyState, LoadState, percent } from "./common";
import { InterfaceIcon } from "../components/InterfaceIcon";
import { enhancedAssessment } from "../local/enhanced";
import {
  VOICE_PASS_SCORE,
  voiceLanguage,
  voicePracticeQuestion,
  voiceQuestion,
  voiceRecallPassed,
  REVIEW_QUIZ_MAX,
  type ReviewQuizQuestion,
  type VoiceAssessment,
  type VoiceContext,
  type VoiceStudyPack,
  type VoiceTurn,
} from "../../../shared/voice";
import {
  evaluateVoice,
  requestReviewQuiz,
  requestStudyPack,
} from "../voice/api";
import type { LocalConcept, Workspace } from "../local/types";
import { loadAskStudy, topicContext } from "../lib/assistant";
import { useGeminiTranscriber } from "../voice/recorder";
import { StudyPack } from "./StudyPack";
type ActiveMethod = Extract<ReviewMethod, "voice-recall" | "quiz">;
const METHODS: ActiveMethod[] = ["voice-recall", "quiz"];
/** Echo asks this many questions about each topic before saving it once. */
export const ECHO_QUESTIONS_PER_TOPIC = 3;
interface AskedQuestion {
  question: string;
  answer: string;
  result: Assessment;
  selfScore?: number;
}
/** Combines a topic's answered questions into the single assessment saved to Progress. */
function combine(items: AskedQuestion[]): Assessment {
  const unique = (lists: string[][]) => [...new Set(lists.flat())].slice(0, 20);
  const last = items[items.length - 1].result;
  return {
    ...last,
    score:
      items.reduce((s, i) => s + (i.selfScore ?? i.result.score), 0) /
      items.length,
    evidenceConfidence:
      items.reduce((s, i) => s + i.result.evidenceConfidence, 0) / items.length,
    covered: unique(items.map((i) => i.result.covered)),
    missing: unique(items.map((i) => i.result.missing)),
    misconceptions: unique(items.map((i) => i.result.misconceptions)),
    feedback: items
      .map((i) => i.result.feedback)
      .join(" ")
      .slice(0, 4000),
  };
}
/** Changes when the notes or language change, so cached questions are regenerated. */
function quizKey(c: LocalConcept, language: string) {
  const text = [language, c.label, c.description, ...c.keyIdeas].join("\u0000");
  let hash = 0;
  for (let i = 0; i < text.length; i++)
    hash = (Math.imul(31, hash) + text.charCodeAt(i)) | 0;
  return `${text.length}:${hash}`;
}
function cachedQuiz(ws: Workspace, c: LocalConcept, language: string) {
  const entry = ws.quizzes?.[c.id];
  return entry && entry.key === quizKey(c, language) ? entry.questions : null;
}
/** Offline fallback: one question per key idea, distractors from other topics' notes. */
function localQuiz(ws: Workspace, c: LocalConcept): ReviewQuizQuestion[] {
  const ideas = (c.keyIdeas.length ? c.keyIdeas : [c.description])
    .filter((t) => t.trim())
    .slice(0, REVIEW_QUIZ_MAX);
  const others = [
    ...new Set(
      ws.concepts
        .filter((o) => o.id !== c.id)
        .flatMap((o) => (o.keyIdeas.length ? o.keyIdeas : [o.description]))
        .filter((t) => t.trim() && !ideas.includes(t)),
    ),
  ];
  if (others.length < 3) return [];
  return ideas.map((idea, n) => {
    const distractors = [0, 1, 2].map(
      (k) => others[(n * 3 + k) % others.length],
    );
    const options = [idea, ...new Set(distractors)];
    const offset = (c.label.length + n) % options.length;
    const rotated = options.slice(offset).concat(options.slice(0, offset));
    return {
      prompt: `Which statement is supported by your notes about ${c.label}?`,
      options: rotated,
      correctIndex: rotated.indexOf(idea),
      explanation: "This statement comes from your notes on this topic.",
    };
  });
}
export function Review({
  initialMethod = "voice-recall",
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
    [quizIndex, setQuizIndex] = useState<number | null>(null),
    [studyPack, setStudyPack] = useState<VoiceStudyPack | null>(null),
    [studyState, setStudyState] = useState<"idle" | "loading" | "error">(
      "idle",
    ),
    [studied, setStudied] = useState(false),
    [asked, setAsked] = useState<AskedQuestion[]>([]),
    // Freezes the question set once a topic's quiz has started.
    [activeQuiz, setActiveQuiz] = useState<ReviewQuizQuestion[] | null>(null),
    [quizStatus, setQuizStatus] = useState<Record<string, "loading" | "error">>(
      {},
    ),
    [nextQuestion, setNextQuestion] = useState("");
  const submission = useRef(crypto.randomUUID()),
    started = useRef(Date.now()),
    locked = useRef(false),
    live = useRef(true),
    abort = useRef<AbortController | null>(null),
    quizRequests = useRef(new Set<string>()),
    fromAsk = params.get("from") === "ask",
    askStudy = useRef(fromAsk ? loadAskStudy() : {}),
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
    // Ask AI hands over the concepts the learner just studied.
    const list = (params.get("concepts") ?? "")
      .split(",")
      .map((id) => decodeURIComponent(id))
      .filter((id) => data.concepts.some((c) => c.id === id));
    if (list.length) {
      setIds([...new Set(list)]);
      return;
    }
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
  const language = voiceLanguage(data?.preferences.language ?? "en-IN");
  // Echo records the spoken answer and Gemini transcribes it; the transcript stays editable.
  const stt = useGeminiTranscriber(
    (t) => {
      setAnswer((s) => (s + " " + t).trim());
      setResult(null);
    },
    {
      language,
      title: concept?.label,
      keyTerms: concept ? [concept.label, ...concept.keyIdeas] : [],
    },
  );
  // Gemini writes each topic's quiz once; the next topic's quiz is prefetched in the background.
  useEffect(() => {
    if (!data || !ids || method !== "quiz" || !consent) return;
    for (const id of [ids[index], ids[index + 1]]) {
      const c = data.concepts.find((x) => x.id === id);
      if (
        !c ||
        cachedQuiz(data, c, language) ||
        quizRequests.current.has(c.id) ||
        quizStatus[c.id] === "error"
      )
        continue;
      quizRequests.current.add(c.id);
      setQuizStatus((s) => ({ ...s, [c.id]: "loading" }));
      requestReviewQuiz(
        topicContext(c, voiceQuestion(c.label, language), language),
        AbortSignal.timeout(30_000),
      )
        .then((questions) =>
          mutate((ws) => {
            (ws.quizzes ??= {})[c.id] = {
              key: quizKey(c, language),
              generatedAt: new Date().toISOString(),
              questions,
            };
          }),
        )
        .then(
          () =>
            live.current &&
            setQuizStatus((s) => {
              const next = { ...s };
              delete next[c.id];
              return next;
            }),
          () =>
            live.current && setQuizStatus((s) => ({ ...s, [c.id]: "error" })),
        )
        .finally(() => quizRequests.current.delete(c.id));
    }
  }, [data, ids, index, method, consent, language, quizStatus]);
  const quiz: ReviewQuizQuestion[] | null =
    !concept || !data
      ? null
      : (activeQuiz ??
        cachedQuiz(data, concept, language) ??
        (consent && quizStatus[concept.id] !== "error"
          ? null
          : localQuiz(data, concept)));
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
    stt.cancel();
    setFinished(true);
  };
  const clearStudy = () => {
    setStudyPack(null);
    setStudyState("idle");
    setStudied(false);
  };
  /** Restart the queue with specific concepts, e.g. to restudy weak topics. */
  const restart = (conceptIds: string[]) => {
    abort.current?.abort();
    speech.stop();
    stt.cancel();
    setMethod("voice-recall");
    setIds(conceptIds);
    setIndex(0);
    setCompleted([]);
    setFinished(false);
    setAnswer("");
    setHints(0);
    setRevealed(false);
    setResult(null);
    setMessage("");
    setSelfScore("");
    setShowGrade(false);
    setQuizIndex(null);
    clearStudy();
    setAsked([]);
    setNextQuestion("");
    setActiveQuiz(null);
    started.current = Date.now();
    submission.current = crypto.randomUUID();
  };
  const advance = () => {
    speech.stop();
    stt.cancel();
    clearStudy();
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
    setAsked([]);
    setNextQuestion("");
    setActiveQuiz(null);
    started.current = Date.now();
    submission.current = crypto.randomUUID();
  };
  const evaluate = async () => {
    if (!concept) return;
    speech.stop();
    if (stt.state === "recording" || stt.state === "transcribing") return;
    setBusy(true);
    setMessage("");
    abort.current = new AbortController();
    try {
      if (method === "quiz") {
        // Checked instantly in the browser: the answer key came with the questions.
        const q = quizQuestion;
        if (!q || !quiz || quizIndex === null) return;
        if (!activeQuiz) setActiveQuiz(quiz);
        const correct = quizIndex === q.correctIndex;
        setResult({
          method: cachedQuiz(data, concept, language)
            ? "gemini"
            : "deterministic",
          score: correct ? 1 : 0,
          covered: correct ? [q.options[q.correctIndex]] : [],
          missing: correct ? [] : [q.options[q.correctIndex]],
          misconceptions: correct ? [] : [q.options[quizIndex]],
          feedback: q.explanation || "Multiple-choice check from your notes.",
          followUp: "",
          evidenceConfidence: 0.45,
          ...(correct ? {} : { correctAnswer: q.options[q.correctIndex] }),
        } as VoiceAssessment);
      } else if (method === "voice-recall" && !consent) {
        setShowSpeech(true);
        setResult(
          assess(
            answer,
            concept.keyIdeas.length ? concept.keyIdeas : [concept.description],
            concept.label,
          ),
        );
        setMessage(
          "This is an approximate local check. For Gemini grading, the correct answer and follow-up questions, tick “Allow Gemini speech processing” under Microphone & speech controls.",
        );
      } else if (method === "voice-recall") {
        const signal = abort.current.signal;
        try {
          const graded = await evaluateVoice(
            voiceContext(),
            answer,
            assistanceTurns(),
            signal,
          );
          if (live.current) setResult(graded);
        } catch (e) {
          if (signal.aborted) throw e;
          if (live.current) {
            setResult(
              assess(
                answer,
                concept.keyIdeas.length
                  ? concept.keyIdeas
                  : [concept.description],
                concept.label,
              ),
            );
            setMessage(
              `${(e as Error).message} An approximate local check is shown instead.`,
            );
          }
        }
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
        items = [...asked, current()],
        combined = combine(items),
        selfScored = items.some((i) => i.selfScore !== undefined),
        score = combined.score;
      await commitReview({
        id: submission.current,
        conceptId: concept.id,
        method,
        result: combined,
        answer:
          items.length === 1
            ? answer
            : items
                .map((i, n) => `Q${n + 1}: ${i.question}\nA: ${i.answer}`)
                .join("\n\n"),
        question: items.map((i) => i.question).join(" | "),
        selfScore: selfScored ? score : undefined,
        hints,
        // Answers given after reading a study pack are recorded as assisted practice.
        revealed: revealed || studied,
        duration,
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
              {c.score < VOICE_PASS_SCORE ? (
                <button className="text-button" onClick={() => restart([c.id])}>
                  · Study again
                </button>
              ) : (
                "· Added to progress"
              )}
            </span>
          </div>
        ))}
        <p className="help-text">
          Skipped concepts did not change memory state. Assessments are
          evidence, not guarantees of later recall. The queue will adapt to your
          saved reviews.
        </p>
        <div className="btn-row">
          {completed.some((c) => c.score < VOICE_PASS_SCORE) && (
            <button
              className="btn btn-primary"
              onClick={() =>
                restart([
                  ...new Set(
                    completed
                      .filter((c) => c.score < VOICE_PASS_SCORE)
                      .map((c) => c.id),
                  ),
                ])
              }
            >
              Restudy weak topics
            </button>
          )}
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
  const voice = method === "voice-recall";
  const quizQuestion =
    method === "quiz" ? (quiz?.[asked.length] ?? null) : null;
  const question =
    method === "quiz"
      ? (quizQuestion?.prompt ?? `Quiz: ${concept.label}`)
      : askStudy.current[concept.id]?.questions[asked.length]
        ? // Questions written with the material the learner studied in Ask AI.
          askStudy.current[concept.id].questions[asked.length]
        : asked.length && nextQuestion
          ? nextQuestion
          : voiceQuestion(concept.label, language);
  const questionCount = voice
      ? ECHO_QUESTIONS_PER_TOPIC
      : Math.max(1, quiz?.length ?? 1),
    lastQuestion = asked.length + 1 >= questionCount;
  function current(): AskedQuestion {
    return {
      question,
      answer,
      result: result!,
      ...(selfScore === "" ? {} : { selfScore: Number(selfScore) }),
    };
  }
  /** Gemini's follow-up targets what the learner missed; fixed localized prompts are the fallback. */
  function followUpFor(item: AskedQuestion, number: number): string {
    const used = new Set(
      [...asked, item].map((a) => a.question.trim().toLowerCase()),
    );
    const followUp = item.result.followUp?.trim() ?? "";
    if (
      item.result.method === "gemini" &&
      followUp.length > 8 &&
      !used.has(followUp.toLowerCase())
    )
      return followUp.slice(0, 1000);
    return voicePracticeQuestion(
      concept!.label,
      number === 1 ? "viva" : "exam",
      language,
    );
  }
  const nextQuestionStep = () => {
    if (!result) return;
    const item = current();
    setNextQuestion(followUpFor(item, asked.length + 1));
    setAsked((list) => [...list, item]);
    stt.cancel();
    speech.stop();
    setAnswer("");
    setResult(null);
    setSelfScore("");
    setShowGrade(false);
    setMessage("");
    setStudyPack(null);
    setStudyState("idle");
    setQuizIndex(null);
  };
  function voiceContext(): VoiceContext {
    return topicContext(concept!, question, language);
  }
  /** Hints and revealed notes are shown to the grader as help, never as learner evidence. */
  function assistanceTurns(): VoiceTurn[] {
    const c = concept!,
      turns: VoiceTurn[] = asked.map((a) => ({
        role: "assistant" as const,
        text: `Earlier question (already asked; do not repeat as followUp): ${a.question}`.slice(
          0,
          4000,
        ),
      }));
    if (hints >= 1)
      turns.push({
        role: "assistant",
        text: `Hint: ${c.keyIdeas[0]?.split(/\s+/).slice(0, 5).join(" ") ?? c.label}`,
      });
    if (hints >= 2)
      turns.push({ role: "assistant", text: c.keyIdeas[0] ?? c.description });
    if (revealed || studied)
      turns.push({
        role: "assistant",
        text: `Notes shown to the learner: ${c.description}`.slice(0, 4000),
      });
    return turns;
  }
  const passed =
    !!result &&
    (selfScore !== ""
      ? Number(selfScore) >= VOICE_PASS_SCORE
      : voiceRecallPassed(result));
  const correctAnswer = (result as VoiceAssessment | null)?.correctAnswer;
  const topic = result && lastQuestion ? combine([...asked, current()]) : null,
    topicPassed =
      !!topic &&
      (asked.some((a) => a.selfScore !== undefined) || selfScore !== ""
        ? topic.score >= VOICE_PASS_SCORE
        : voiceRecallPassed(topic));
  const study = async () => {
    if (!result || studyState === "loading") return;
    if (!consent) {
      setShowSpeech(true);
      setMessage(
        "Study material is written by Gemini. Allow Gemini processing first.",
      );
      return;
    }
    setStudyState("loading");
    setMessage("");
    abort.current = new AbortController();
    const signal = abort.current.signal;
    try {
      const pack = await requestStudyPack(
        voiceContext(),
        answer,
        result,
        signal,
      );
      if (live.current) {
        setStudyPack(pack);
        setStudied(true);
        setStudyState("idle");
      }
    } catch (e) {
      if (live.current && !signal.aborted) {
        setStudyState("error");
        setMessage(
          `${(e as Error).message} You can still use Reveal notes to restudy.`,
        );
      }
    }
  };
  const tryAgain = () => {
    // A retry after seeing the correct answer is assisted practice, not independent recall.
    if (result && !passed) setStudied(true);
    stt.cancel();
    setAnswer("");
    setResult(null);
    setSelfScore("");
    setShowGrade(false);
    setMessage("");
  };
  const stepped = voice || !!quizQuestion,
    recording = stt.state === "recording",
    transcribing = stt.state === "transcribing";
  const methodNames: Record<ActiveMethod, string> = {
    "voice-recall": "Echo",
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
        <span className="review-session-count">
          {index + 1} of {ids.length}
          {voice && ` · Question ${asked.length + 1} of ${questionCount}`}
        </span>
        <div className="review-session-controls">
          <div
            className="review-methods"
            role="group"
            aria-label="Review method"
          >
            {METHODS.map((m) => (
              <button
                type="button"
                key={m}
                aria-pressed={method === m}
                disabled={
                  busy ||
                  !!result ||
                  recording ||
                  transcribing ||
                  !!asked.length
                }
                onClick={() => {
                  if (method === m) return;
                  speech.stop();
                  stt.cancel();
                  setMethod(m);
                  setQuizIndex(null);
                  setAnswer("");
                }}
              >
                {methodNames[m]}
              </button>
            ))}
          </div>
          <button
            className="text-button"
            onClick={finish}
            aria-label="End session"
          >
            End
          </button>
        </div>
      </div>
      <progress max={ids.length} value={index} aria-label="Session progress" />
      {fromAsk && askStudy.current[concept.id] && (
        <p className="note note-info ask-review-banner" role="status">
          Checking what you studied in Ask AI: <strong>{concept.label}</strong>.
          These questions come from the material you just learned.
        </p>
      )}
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
              disabled={recording || transcribing}
              onClick={() => speech.speak(question)}
            >
              <InterfaceIcon name="sound" size={15} /> Replay question
            </button>
          )}
          {method === "quiz" ? (
            quizQuestion ? (
              <fieldset className="quiz-options">
                <legend className="sr-only">Choose the correct answer</legend>
                {quizQuestion.options.map((o, i) => (
                  <label
                    key={`${asked.length}-${i}`}
                    className={
                      "quiz-choice" +
                      (quizIndex === i ? " selected" : "") +
                      (result && i === quizQuestion.correctIndex
                        ? " correct"
                        : "") +
                      (result &&
                      quizIndex === i &&
                      i !== quizQuestion.correctIndex
                        ? " wrong"
                        : "")
                    }
                  >
                    <input
                      type="radio"
                      name="recall-option"
                      checked={quizIndex === i}
                      onChange={() => {
                        setQuizIndex(i);
                        setAnswer(o);
                      }}
                      disabled={busy || !!result}
                    />
                    {o}
                  </label>
                ))}
                {!consent &&
                  !activeQuiz &&
                  !cachedQuiz(data, concept, language) && (
                    <label className="check-line help-text">
                      <input
                        type="checkbox"
                        checked={consent}
                        onChange={(e) => setConsent(e.target.checked)}
                      />
                      These are offline questions. Allow Gemini to write better
                      questions from this topic’s notes.
                    </label>
                  )}
              </fieldset>
            ) : (
              <div className="quiz-pending" role="status">
                {consent && quizStatus[concept.id] !== "error" ? (
                  <p>
                    <span className="spinner" aria-hidden="true" /> ReCall AI is
                    writing questions from your notes…
                  </p>
                ) : (
                  <>
                    <p>
                      {quizStatus[concept.id] === "error"
                        ? "Gemini could not write questions just now, and there are not enough other topics for an offline quiz."
                        : "Let Gemini write at least 3 questions on this topic from your notes."}
                    </p>
                    {quizStatus[concept.id] === "error" ? (
                      <button
                        className="btn"
                        onClick={() =>
                          setQuizStatus((s) => {
                            const next = { ...s };
                            delete next[concept.id];
                            return next;
                          })
                        }
                      >
                        Retry
                      </button>
                    ) : (
                      <label className="check-line">
                        <input
                          type="checkbox"
                          checked={consent}
                          onChange={(e) => setConsent(e.target.checked)}
                        />
                        Allow Gemini to write quiz questions. This topic’s notes
                        are sent to Google Gemini.
                      </label>
                    )}
                  </>
                )}
              </div>
            )
          ) : (
            <>
              {voice && recording && (
                <div className="echo-recording">
                  <div
                    className="voice-input-meter"
                    role="meter"
                    aria-label="Microphone input level"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(stt.level * 100)}
                  >
                    <span
                      style={{ width: `${Math.round(stt.level * 100)}%` }}
                    />
                  </div>
                  <span className="help-text">
                    {stt.seconds}s of {stt.maxSeconds}s
                  </span>
                </div>
              )}
              <textarea
                className={voice ? "echo-transcript" : "recall-answer"}
                aria-label="Your answer or corrected transcript"
                disabled={busy || recording || transcribing}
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
              {voice && (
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
              )}
              <button
                className={
                  voice ? "btn btn-primary echo-done" : "btn btn-primary"
                }
                aria-label={
                  voice && recording
                    ? "Stop recording and transcribe"
                    : voice && answer.trim().length < 3
                      ? "Start voice recall"
                      : "Assess my answer"
                }
                disabled={
                  busy ||
                  transcribing ||
                  stt.state === "requesting-permission" ||
                  (voice && !!result && !recording) ||
                  (!voice && (!quizQuestion || quizIndex === null || !!result))
                }
                onClick={() => {
                  if (voice && recording) void stt.finish();
                  else if (voice && answer.trim().length < 3) {
                    if (consent) void stt.start(true);
                    else setShowSpeech(true);
                  } else void evaluate();
                }}
              >
                {busy
                  ? "Checking…"
                  : voice
                    ? transcribing
                      ? "Transcribing…"
                      : recording
                        ? "Done speaking"
                        : answer.trim().length < 3
                          ? "Start"
                          : "Check"
                    : "Check"}
              </button>
              {voice && (
                <button
                  className="btn btn-quiet"
                  aria-label="Type instead"
                  onClick={() => {
                    speech.stop();
                    stt.cancel();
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
              <span className={recording ? "listening-dot" : ""} />
              {recording
                ? "Recording… take your time, then press Done speaking."
                : transcribing
                  ? "ReCall AI is transcribing your answer…"
                  : stt.state === "requesting-permission"
                    ? "Waiting for microphone permission…"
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
                {voice
                  ? "Allow Gemini speech processing. Your recording, this topic’s notes and your answer are sent to Google Gemini for transcription, grading and study help. No recording is retained."
                  : "Allow browser speech processing. Audio may go to your browser’s speech provider. No recording is retained."}
              </label>
              <div className="btn-row">
                <button
                  className="btn"
                  disabled={
                    !!result ||
                    (voice
                      ? recording || transcribing
                      : speech.state === "listening")
                  }
                  onClick={() =>
                    voice ? void stt.start(consent) : void speech.start(consent)
                  }
                >
                  Start microphone
                </button>
                <button
                  className="btn"
                  onClick={() =>
                    voice && recording ? void stt.finish() : speech.stop()
                  }
                >
                  Stop microphone / type
                </button>
                <span role="status">{voice ? stt.state : speech.state}</span>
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
          {(voice ? stt.error : speech.error) && (
            <p className="note note-info" role="status">
              {voice ? stt.error : speech.error}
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
              {!voice && (
                <p className="assessment-followup">{result.followUp}</p>
              )}
              {stepped && (
                <p
                  className={`note ${passed ? "note-ok" : "note-info"} recall-outcome`}
                  role="status"
                >
                  <strong>
                    {voice
                      ? passed
                        ? "Accurate recall."
                        : "Not accurate yet."
                      : passed
                        ? "Correct."
                        : "Not quite."}
                  </strong>{" "}
                  {!lastQuestion
                    ? passed
                      ? "Go on to the next question."
                      : voice
                        ? "Read the correct answer below. You can try again, study the topic, or go on to the next question."
                        : "The correct answer is below. Go on when you’re ready."
                    : topicPassed
                      ? `Topic score ${percent(topic!.score)} across ${questionCount} questions. Add it to Progress to strengthen this memory.`
                      : `Topic score ${percent(topic!.score)} across ${questionCount} questions. Study the gaps and try again, or save it as needing practice so it comes back sooner.`}
                </p>
              )}
              {stepped && !passed && (
                <section className="correct-answer" aria-label="Correct answer">
                  <h3>Correct answer</h3>
                  <p>{correctAnswer ?? concept.description}</p>
                  {!voice && result.feedback && (
                    <p className="help-text">{result.feedback}</p>
                  )}
                  {voice && !correctAnswer && (
                    <p className="help-text">
                      Shown from your notes because Gemini grading was
                      unavailable.
                    </p>
                  )}
                </section>
              )}
              <div className="btn-row">
                {!voice && !consent && lastQuestion && !topicPassed && (
                  <label className="check-line">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(e) => setConsent(e.target.checked)}
                    />
                    Allow Gemini to write study material. This topic’s notes and
                    your answers are sent to Google Gemini.
                  </label>
                )}
                {(voice
                  ? !passed
                  : stepped && lastQuestion && !topicPassed) && (
                  <>
                    <button
                      className={`btn ${lastQuestion && !topicPassed ? "btn-primary" : ""}`}
                      disabled={busy || studyState === "loading" || !!studyPack}
                      onClick={() => void study()}
                    >
                      {studyState === "loading"
                        ? "Preparing study material…"
                        : studyState === "error"
                          ? "Retry study material"
                          : "Study this topic"}
                    </button>
                    {voice && (
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={tryAgain}
                      >
                        Try again
                      </button>
                    )}
                  </>
                )}
                {stepped && !lastQuestion ? (
                  <button
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={nextQuestionStep}
                  >
                    Next question
                  </button>
                ) : (
                  <button
                    className={`btn ${!stepped || topicPassed ? "btn-primary" : "btn-quiet"}`}
                    aria-label="Save review and continue"
                    disabled={busy}
                    onClick={() => void save()}
                  >
                    {!stepped
                      ? "Save & next"
                      : topicPassed
                        ? "Add to progress"
                        : "Save attempt & next"}
                  </button>
                )}
                {voice && (
                  <button
                    className="btn btn-quiet"
                    onClick={() => setShowGrade(!showGrade)}
                  >
                    Score it myself
                  </button>
                )}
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
          {voice && studyPack && (
            <>
              <StudyPack pack={studyPack} />
              {result && !passed && (
                <div className="btn-row">
                  <button className="btn btn-primary" onClick={tryAgain}>
                    I’ve studied it — try again
                  </button>
                </div>
              )}
            </>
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
