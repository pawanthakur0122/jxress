import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  VOICE_CATEGORIES,
  voiceLanguage,
  voicePracticeQuestion,
  VOICE_PAPER_QUESTIONS_MAX,
  type VoiceCategory,
  type VoiceContext,
  type VoicePracticeSession,
  type VoiceConversationAssessment,
  type VoiceTurn,
} from "../../../shared/voice";
import { commitReview, mutate, useWorkspace } from "../local/store";
import { useGeminiLive } from "../voice/live";
import { evaluateConversation } from "../voice/api";
import { EmptyState, LoadState } from "./common";
import { paperQuestionCounts, paperQuestionsFor } from "../lib/paperQuestions";
import { VoicePracticeReport } from "./VoicePracticeReport";
type Phase = "setup" | "conversation" | "evaluating" | "retry" | "results";
export function VoiceStudio() {
  const { data, error } = useWorkspace();
  const [params] = useSearchParams();
  const [category, setCategory] = useState<VoiceCategory | "">(""),
    [courseId, setCourseId] = useState(""),
    [selected, setSelected] = useState<string[]>([]),
    [practice, setPractice] = useState<VoicePracticeSession | null>(null);
  const [phase, setPhase] = useState<Phase>("setup"),
    [answer, setAnswer] = useState(""),
    [draft, setDraft] = useState(""),
    [consent, setConsent] = useState(false),
    [message, setMessage] = useState(""),
    [preparing, setPreparing] = useState(false);
  const mounted = useRef(true),
    locked = useRef(false),
    initialized = useRef(false),
    request = useRef<AbortController | null>(null);
  const pending = useRef<{
    report: VoiceConversationAssessment;
    transcript: string;
    turns: VoiceTurn[];
    duration: number;
  } | null>(null);
  const live = useGeminiLive((text) => {
    if (!locked.current) setAnswer(text);
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      request.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!data || initialized.current) return;
    initialized.current = true;
    const requested = params.get("category");
    if (VOICE_CATEGORIES.some((c) => c.id === requested))
      setCategory(requested as VoiceCategory);
    // ?concept=id or ?concepts=a,b: topics from one subject, as Exam Prep links them.
    const ids = [
      ...(params.get("concepts") ?? "").split(","),
      params.get("concept") ?? "",
    ];
    const found = ids
      .map((id) => data.concepts.find((c) => c.id === id))
      .filter((c) => !!c);
    if (found.length) {
      const course = found[0].courseId;
      setCourseId(course);
      setSelected(
        [
          ...new Set(
            found.filter((c) => c.courseId === course).map((c) => c.id),
          ),
        ].slice(0, 5),
      );
    }
  }, [data, params]);
  const language = voiceLanguage(data?.preferences.language ?? "en-IN");
  const nodes = (
    practice?.selectedTopics ?? selected.map((conceptId) => ({ conceptId }))
  )
    .map((t) => data?.concepts.find((c) => c.id === t.conceptId))
    .filter((c) => !!c);
  const activeCategory = category || practice?.category || "revision";
  // "Practise aloud" on a saved question starts with that exact question.
  const preferred = data?.questions.find(
    (q) => q.id === params.get("question") && q.confirmed && q.conceptId,
  );
  const topics = nodes.map((node) => {
    // Exam preparation asks the exact questions saved from the learner's papers first.
    let paper =
      activeCategory === "exam" && data
        ? paperQuestionsFor(data, node.id).map((q) => q.text.slice(0, 1000))
        : [];
    if (activeCategory === "exam" && preferred?.conceptId === node.id) {
      const first = preferred.text.slice(0, 1000);
      paper = [first, ...paper.filter((t) => t !== first)].slice(
        0,
        VOICE_PAPER_QUESTIONS_MAX,
      );
    }
    return {
      conceptId: node.id,
      title: node.label.slice(0, 100),
      question:
        paper[0] ??
        voicePracticeQuestion(node.label, activeCategory, language).slice(
          0,
          1000,
        ),
      sourceText: (node.excerpt || node.description).slice(0, 6000),
      keyIdeas: node.keyIdeas.slice(0, 8).map((k) => k.slice(0, 3000)),
      ...(paper.length ? { paperQuestions: paper } : {}),
    };
  });
  const context: VoiceContext | null = topics.length
    ? {
        conceptId: topics[0].conceptId,
        title: topics[0].title,
        question: topics[0].question,
        sourceText: topics[0].sourceText,
        keyIdeas: topics[0].keyIdeas,
        category: activeCategory,
        language,
        topics,
      }
    : null;
  const fromPaper = !!topics[0]?.paperQuestions?.length;
  const busy = preparing || phase === "evaluating" || live.finalizing,
    connecting = ["requesting-permission", "connecting"].includes(live.state);
  useEffect(() => {
    if (practice && !nodes.length) {
      live.stop();
      request.current?.abort();
    }
  }, [practice?.id, nodes.length, live.stop]);
  const begin = async () => {
    if (!data || !category || !courseId || !selected.length || locked.current)
      return;
    locked.current = true;
    setPreparing(true);
    setMessage("");
    try {
      const now = new Date().toISOString();
      const session: VoicePracticeSession = {
        id: crypto.randomUUID(),
        category,
        courseId,
        courseName:
          data.courses.find((c) => c.id === courseId)?.name ??
          "Uploaded subject",
        startedAt: now,
        updatedAt: now,
        status: "in-progress",
        confusionChecked: false,
        selectedTopics: selected.map((id) => ({
          conceptId: id,
          label: data.concepts.find((c) => c.id === id)!.label,
        })),
        topics: [],
      };
      await mutate((ws) => {
        (ws.voiceSessions ??= []).push(session);
      });
      if (mounted.current) {
        setPractice(session);
        setPhase("conversation");
      }
    } catch (e) {
      if (mounted.current)
        setMessage(
          e instanceof Error
            ? e.message
            : "Could not start practice. Please retry.",
        );
    } finally {
      locked.current = false;
      if (mounted.current) setPreparing(false);
    }
  };
  const saveReport = async () => {
    const saved = pending.current;
    if (!saved || !practice || !context) return;
    for (const item of saved.report.topics) {
      const topic = context.topics!.find((t) => t.conceptId === item.conceptId);
      if (!topic)
        throw new Error("The assessment included an unselected topic.");
      await commitReview({
        id: `${practice.id}:${item.conceptId}`,
        conceptId: item.conceptId,
        method: "voice-recall",
        result: item.assessment,
        answer: item.answer,
        hints: item.assessment.assistanceUsed ? 1 : 0,
        revealed: false,
        duration: Math.round(
          saved.duration / Math.max(1, saved.report.topics.length),
        ),
        language,
        question: topic.question,
        voicePractice: { sessionId: practice.id, topicLabel: topic.title },
      });
    }
    const completed = await mutate((ws) => {
      const session = ws.voiceSessions?.find((s) => s.id === practice.id);
      if (!session) throw new Error("Practice session could not be found.");
      session.status = saved.transcript.trim() ? "completed" : "ended";
      session.feedback = saved.report.feedback;
      session.updatedAt = session.completedAt = new Date().toISOString();
      return structuredClone(session);
    });
    if (mounted.current) {
      setPractice(completed);
      pending.current = null;
      setPhase("results");
      setMessage("");
    }
  };
  const stopAndEvaluate = async () => {
    if (!practice || !context || locked.current) return;
    if (!pending.current && !consent && (live.connected || answer.trim())) {
      setMessage(
        "Allow Gemini processing before evaluating your conversation.",
      );
      return;
    }
    locked.current = true;
    setPhase("evaluating");
    setMessage("");
    request.current = new AbortController();
    try {
      if (!pending.current) {
        const transcript = await live.finishAnswer(answer);
        const turns = live.getTurns();
        live.stop();
        if (!mounted.current) return;
        setAnswer(transcript);
        const report =
          transcript.trim().length >= 3
            ? await evaluateConversation(
                context,
                transcript,
                turns,
                request.current.signal,
              )
            : {
                topics: [],
                feedback:
                  "No readable learner answer was available to assess. No understanding score was created.",
              };
        pending.current = {
          report,
          transcript,
          turns,
          duration: Math.max(
            0,
            Math.round((Date.now() - Date.parse(practice.startedAt)) / 1000),
          ),
        };
      }
      await saveReport();
    } catch (e) {
      live.stop();
      if (mounted.current && !request.current.signal.aborted) {
        setPhase("retry");
        setMessage(
          e instanceof Error
            ? e.message
            : "Evaluation failed. Your conversation is kept; please retry.",
        );
      }
    } finally {
      locked.current = false;
    }
  };
  if (!data) return <LoadState error={error} />;
  if (!data.concepts.length && !practice)
    return (
      <EmptyState
        title="Something to discuss first."
        description="Upload your notes, then have a live study conversation with Gemini."
        to="/app/upload"
        action="Add notes"
      />
    );
  if (phase === "setup") {
    const counts = paperQuestionCounts(data),
      paperCount = (id: string) =>
        category === "exam" ? (counts.get(id) ?? 0) : 0;
    // Exam preparation lists topics with saved paper questions first.
    const available = data.concepts
      .filter(
        (c) => c.courseId === courseId && (c.excerpt || c.description).trim(),
      )
      .sort((a, b) => paperCount(b.id) - paperCount(a.id));
    const coursePaperQuestions = available.reduce(
        (n, c) => n + paperCount(c.id),
        0,
      ),
      selectedPaperQuestions = selected.reduce(
        (n, id) => n + Math.min(paperCount(id), VOICE_PAPER_QUESTIONS_MAX),
        0,
      );
    return (
      <div className="feature-page voice-studio">
        <header>
          <p className="recall-section-index">VOICE STUDIO</p>
          <h1>What are you preparing for?</h1>
          <p className="lede">
            Choose your uploaded topics, then talk naturally with Gemini. Your
            conversation is evaluated only after you click Stop conversation.
          </p>
        </header>
        <fieldset className="voice-category-options">
          <legend>Preparation category</legend>
          {VOICE_CATEGORIES.map((c) => (
            <label
              key={c.id}
              className={`voice-category-option ${category === c.id ? "selected" : ""}`}
            >
              <input
                type="radio"
                name="voice-category"
                value={c.id}
                checked={category === c.id}
                onChange={() => setCategory(c.id)}
              />
              <strong>{c.label}</strong>
              <span>{c.instruction}</span>
            </label>
          ))}
        </fieldset>
        <section className="panel voice-setup-sources">
          <label className="field">
            Uploaded subject
            <select
              aria-label="Uploaded subject"
              value={courseId}
              onChange={(e) => {
                setCourseId(e.target.value);
                setSelected(
                  data.concepts
                    .filter(
                      (c) =>
                        c.courseId === e.target.value &&
                        (c.excerpt || c.description).trim(),
                    )
                    .sort((a, b) => paperCount(b.id) - paperCount(a.id))
                    .slice(0, 3)
                    .map((c) => c.id),
                );
              }}
            >
              <option value="">Choose a subject</option>
              {data.courses
                .filter((c) => data.concepts.some((n) => n.courseId === c.id))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          {!!available.length && (
            <fieldset className="voice-topic-options">
              <legend>Topics to discuss (up to 5)</legend>
              {available.map((t) => (
                <label className="check-line" key={t.id}>
                  <input
                    type="checkbox"
                    checked={selected.includes(t.id)}
                    disabled={!selected.includes(t.id) && selected.length >= 5}
                    onChange={(e) =>
                      setSelected((ids) =>
                        e.target.checked
                          ? [...ids, t.id]
                          : ids.filter((id) => id !== t.id),
                      )
                    }
                  />
                  {t.label}
                  {paperCount(t.id) > 0 && (
                    <span className="voice-paper-tag">
                      {paperCount(t.id)} exam paper{" "}
                      {paperCount(t.id) === 1 ? "question" : "questions"}
                    </span>
                  )}
                </label>
              ))}
            </fieldset>
          )}
          {category === "exam" && !!courseId && (
            <p className="voice-paper-note" role="status">
              {selectedPaperQuestions ? (
                <>
                  Gemini will ask the {selectedPaperQuestions}{" "}
                  {selectedPaperQuestions === 1 ? "question" : "questions"} from
                  your exam papers for these topics first, word for word.
                </>
              ) : coursePaperQuestions ? (
                <>
                  Select the topics marked with exam paper questions to practise
                  the exact questions from your papers.
                </>
              ) : (
                <>
                  No saved exam-paper questions for this subject yet.{" "}
                  <Link to="/app/exams">Check a question paper</Link> in Exam
                  Prep to practise its exact questions.
                </>
              )}
            </p>
          )}
          <p className="help-text">
            Gemini follows English, Hindi, Kannada, Telugu, Nepali and
            mixed-language speech. The final category, scores and assessed
            topics are saved to Progress when you stop. No audio recording is
            saved.
          </p>
          <button
            className="btn btn-primary"
            disabled={!category || !courseId || !selected.length || preparing}
            onClick={() => void begin()}
          >
            {preparing ? "Starting…" : "Begin practice"}
          </button>
        </section>
        {message && (
          <p role="alert" className="note note-error">
            {message}
          </p>
        )}
      </div>
    );
  }
  if (phase === "results" && practice)
    return (
      <div className="feature-page voice-studio voice-complete">
        <p className="recall-section-index">VOICE STUDIO</p>
        <h1>Your conversation results</h1>
        <VoicePracticeReport session={practice} />
        <p className="help-text">
          Only your explanations count as evidence. Topics taught by Gemini are
          marked as assisted practice. AI assessments are estimates.
        </p>
        <div className="btn-row">
          <Link className="btn btn-primary" to="/app/progress">
            View progress
          </Link>
          <button
            className="btn"
            onClick={() => {
              setPractice(null);
              setAnswer("");
              setDraft("");
              pending.current = null;
              setPhase("setup");
            }}
          >
            Practise again
          </button>
        </div>
      </div>
    );
  if (!practice || !context)
    return (
      <EmptyState
        title="These topics are no longer available."
        description="Your previous results remain in Progress."
        to="/app/progress"
        action="View progress"
      />
    );
  return (
    <div className="feature-page voice-studio">
      <header className="voice-studio-header">
        <div>
          <p className="recall-section-index">
            VOICE STUDIO ·{" "}
            {VOICE_CATEGORIES.find((c) => c.id === practice.category)?.label}
          </p>
          <h1>Let’s talk it through.</h1>
          <p className="lede">
            {practice.courseName} · Answer, ask questions, and interrupt
            naturally. Scores appear only after you stop.
          </p>
        </div>
      </header>
      <div className="voice-session-toolbar">
        <span>{practice.selectedTopics.map((t) => t.label).join(" · ")}</span>
        <span>English · हिन्दी · ಕನ್ನಡ · తెలుగు</span>
      </div>
      <section className="voice-question-card" aria-label="Starting question">
        <span className="voice-concept-label">
          {fromPaper ? "From your exam paper" : "Starting question"}
        </span>
        <h2 className="recall-question" lang={fromPaper ? undefined : language}>
          {context.question}
        </h2>
        <p>
          {fromPaper
            ? `Gemini asks the ${topics.reduce((n, t) => n + (t.paperQuestions?.length ?? 0), 0)} questions saved from your exam papers first, word for word, then follows up.`
            : "Gemini asks follow-ups and answers your questions during the conversation."}
        </p>
      </section>
      <div className="voice-studio-grid">
        <section
          className="voice-conversation panel"
          aria-label="Live conversation"
        >
          <div className="voice-conversation-heading">
            <h2>Conversation</h2>
            <span
              role="status"
              className={`voice-status ${live.microphone ? "is-listening" : ""}`}
            >
              {live.finalizing
                ? "Finishing the transcript…"
                : phase === "evaluating"
                  ? "Evaluating the conversation…"
                  : connecting
                    ? "Connecting to ReCall AI…"
                    : live.state === "speaking"
                      ? "ReCall AI is speaking — you can interrupt"
                      : live.microphone
                        ? "Listening — speak naturally"
                        : live.connected
                          ? "Microphone paused"
                          : "Ready when you are"}
            </span>
          </div>
          <div
            className="voice-conversation-log"
            role="log"
            aria-label="Conversation transcript"
            aria-live="polite"
          >
            {live.turns.length ? (
              live.turns.map((turn, i) => (
                <article key={i} className={`voice-turn ${turn.role}`}>
                  <strong>{turn.role === "user" ? "You" : "Gemini"}</strong>
                  <p>{turn.text}</p>
                </article>
              ))
            ) : (
              <div className="voice-conversation-empty">
                <p>
                  Start the conversation. Gemini will ask the first question,
                  listen to your answer, and reply.
                </p>
                <p className="help-text">
                  You can ask Gemini to explain anything in the selected notes.
                </p>
              </div>
            )}
          </div>
          <div
            className="voice-input-meter"
            role="meter"
            aria-label="Microphone input level"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(live.level * 100)}
          >
            <span style={{ width: `${Math.round(live.level * 100)}%` }} />
          </div>
          <div className="voice-live-actions">
            {!live.connected ? (
              <button
                className="btn btn-primary"
                disabled={!consent || busy || connecting || phase === "retry"}
                onClick={() => void live.start(context, consent, answer)}
              >
                {connecting
                  ? "Connecting…"
                  : answer.trim()
                    ? "Reconnect conversation"
                    : "Start conversation"}
              </button>
            ) : (
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  live.microphone
                    ? void live.pauseMicrophone()
                    : void live.resumeMicrophone()
                }
              >
                {live.microphone ? "Pause microphone" : "Resume microphone"}
              </button>
            )}
            {connecting ? (
              <button className="btn" onClick={live.stop}>
                Cancel connection
              </button>
            ) : (
              <button
                className="btn btn-primary"
                disabled={busy}
                onClick={() => void stopAndEvaluate()}
              >
                {phase === "evaluating"
                  ? "Evaluating…"
                  : phase === "retry"
                    ? pending.current
                      ? "Retry saving results"
                      : "Retry evaluation"
                    : "Stop conversation"}
              </button>
            )}
          </div>
          <label className="check-line voice-consent">
            <input
              type="checkbox"
              checked={consent}
              disabled={busy}
              onChange={(e) => {
                setConsent(e.target.checked);
                if (!e.target.checked) live.stop();
              }}
            />
            I allow my selected notes and microphone audio to be sent to Google
            Gemini. Final assessed answers and results are saved to my workspace
            when I stop.
          </label>
          <p className="help-text">
            ReCall does not save raw audio. Headphones help prevent speaker
            feedback. <Link to="/privacy">Privacy</Link>
          </p>
          {live.error && (
            <p role="status" className="note note-info">
              {live.error}
            </p>
          )}
          {live.connected && (
            <form
              className="voice-chat-message"
              onSubmit={(e) => {
                e.preventDefault();
                if (live.sendText(draft)) setDraft("");
              }}
            >
              <label className="field">
                Message to Gemini
                <input
                  aria-label="Message to Gemini"
                  value={draft}
                  maxLength={4000}
                  disabled={busy}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Ask a question or type your reply…"
                />
              </label>
              <button className="btn" disabled={busy || !draft.trim()}>
                Send message
              </button>
            </form>
          )}
        </section>
        <section className="voice-answer panel" aria-label="Your explanation">
          <h2>Your words</h2>
          <p className="help-text">
            This transcript contains your speech and typed messages. Gemini’s
            replies stay in the conversation. No grading happens while you talk.
          </p>
          <textarea
            aria-label="Your answer or corrected transcript"
            rows={12}
            maxLength={20000}
            value={answer}
            disabled={busy || live.connected || connecting || !!pending.current}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder="Your words appear here as you speak. You can also type an explanation before stopping."
          />
          <p className="help-text">
            Click Stop conversation when you are finished. The last audio
            samples and delayed words are collected before the conversation is
            assessed against your notes.
          </p>
          {message && (
            <p className="note note-error" role="alert">
              {message}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
