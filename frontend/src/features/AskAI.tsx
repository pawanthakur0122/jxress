import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { Link } from "react-router-dom";
import { similarity, words } from "../../../shared/intelligence";
import {
  voiceLanguage,
  voiceQuestion,
  type VoiceLanguage,
  type VoiceStudyPack,
} from "../../../shared/voice";
import { useWorkspace } from "../local/store";
import type { Workspace } from "../local/types";
import { askAssistant, requestLearnPack } from "../voice/api";
import { useGeminiTranscriber } from "../voice/recorder";
import { InterfaceIcon } from "../components/InterfaceIcon";
import { LoadState, percent } from "./common";
import { memoryStatus } from "./presentation";
import { StudyPack } from "./StudyPack";
import {
  askText,
  detectLanguage,
  forgettingReport,
  isForgettingQuestion,
  memorySummary,
  noteFor,
  rememberAskStudy,
  reviewLinkFor,
  topicContext,
  type ForgettingGroup,
} from "../lib/assistant";

type Turn =
  | {
      kind: "notes";
      id: string;
      question: string;
      answer: string;
      conceptId?: string;
      source?: string;
      page?: number;
      gap: boolean;
    }
  | {
      kind: "forgetting";
      id: string;
      question: string;
      language: VoiceLanguage;
      intro?: string;
      groups: ForgettingGroup[];
      atRisk: string[];
    }
  | {
      kind: "gemini";
      id: string;
      question: string;
      language: VoiceLanguage;
      answer: string;
      conceptIds: string[];
      basis: "notes" | "general";
    }
  | {
      kind: "learn";
      id: string;
      question: string;
      language: VoiceLanguage;
      conceptId: string;
      pack: VoiceStudyPack;
    }
  | {
      kind: "consent";
      id: string;
      question: string;
      language: VoiceLanguage;
      conceptId: string;
    }
  | { kind: "pending"; id: string; question: string; text: string }
  | {
      kind: "error";
      id: string;
      question: string;
      text: string;
      retry?: () => void;
    };

/** Words that say how to answer, not what the question is about; they must not count as a notes match. */
const QUESTION_WORDS = new Set(
  "work works working explain explanation describe define definition meaning mean difference between compare comparison example give tell about simple simply please know understand help need want detail short brief note question answer write list".split(
    " ",
  ),
);
const topicWords = (text: string) =>
  words(text).filter((w) => !QUESTION_WORDS.has(w));

/** Local, offline answer from the learner's own notes (no AI service). */
function answerFromNotes(question: string, data: Workspace): Turn {
  const turn = {
    kind: "notes" as const,
    id: crypto.randomUUID(),
    question,
    answer: "",
    gap: false,
  };
  if (/\b(viva|questions)\b/i.test(question))
    return {
      ...turn,
      answer:
        data.concepts
          .slice(0, 5)
          .map(
            (c, i) =>
              `${i + 1}. Explain ${c.label}. What assumptions does it depend on, and where would you apply it?`,
          )
          .join("\n\n") ||
        "Add your notes first so questions can refer to material you’ve actually learned.",
      conceptId: data.concepts[0]?.id,
      source: "Questions based on your confirmed concepts",
    };
  // A note only counts if it shares an actual topic word with the question.
  const asked = topicWords(question);
  const ranked = data.concepts
    .map((c) => {
      const text = `${c.label} ${c.description} ${c.keyIdeas.join(" ")}`,
        vocabulary = new Set(words(text));
      return {
        concept: c,
        score: asked.some((w) => vocabulary.has(w))
          ? similarity(asked.join(" "), text)
          : 0,
      };
    })
    .sort((a, b) => b.score - a.score);
  const best = ranked[0];
  if (!best || best.score < 0.16) {
    const gap = data.questions.find(
      (q) => !q.conceptId && similarity(question, q.text) > 0.3,
    );
    return {
      ...turn,
      gap: true,
      answer:
        "This isn’t covered in your notes yet." +
        (gap
          ? ` A related question appeared in ${gap.year} (${gap.marks} marks).`
          : "") +
        " ReCall AI can answer it from general knowledge.",
      source: "No matching source in your notes",
    };
  }
  const source = data.sources.find((s) => s.id === best.concept.sourceId),
    last = data.reviews.filter((r) => r.conceptId === best.concept.id).at(-1);
  return {
    ...turn,
    answer:
      best.concept.description +
      (last && last.score < 0.5
        ? "\n\nYour last recall attempt for this concept was incomplete."
        : ""),
    conceptId: best.concept.id,
    source: source?.name ?? "Your confirmed notes",
    page: best.concept.page,
  };
}

function retentionColor(retention: number) {
  const status = memoryStatus(retention);
  return status === "risk"
    ? "var(--ret-0)"
    : status === "strong"
      ? "var(--ret-100)"
      : "var(--ret-50)";
}

const CHAT_KEY = "recall.ask.chat.v1",
  CONSENT_KEY = "recall.ask.gemini";
type SavedChat = { turns: Turn[]; studied: string[]; chatted: boolean };
const SAVED_KINDS = new Set(["notes", "gemini", "learn", "forgetting"]);

function loadChat(scope: string): SavedChat | null {
  try {
    const saved = JSON.parse(
      sessionStorage.getItem(`${CHAT_KEY}.${scope}`) ?? "null",
    ) as SavedChat | null;
    return saved && Array.isArray(saved.turns) ? saved : null;
  } catch {
    return null;
  }
}
function saveChat(scope: string, chat: SavedChat) {
  try {
    sessionStorage.setItem(
      `${CHAT_KEY}.${scope}`,
      JSON.stringify({
        ...chat,
        // Only finished answers are kept; pending, error and permission turns are not.
        turns: chat.turns.filter((t) => SAVED_KINDS.has(t.kind)).slice(-30),
      }),
    );
  } catch {
    /* Storage full or unavailable: the chat simply isn't kept. */
  }
}
function storedConsent() {
  try {
    return localStorage.getItem(CONSENT_KEY) === "1";
  } catch {
    return false;
  }
}

/** Copies an answer to the clipboard and briefly confirms it. */
function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="icon-btn ask-copy"
      aria-label={copied ? "Copied" : "Copy answer"}
      title={copied ? "Copied" : "Copy answer"}
      onClick={() =>
        void navigator.clipboard
          ?.writeText(text)
          .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          })
          .catch(() => undefined)
      }
    >
      <InterfaceIcon name={copied ? "check" : "copy"} size={15} />
    </button>
  );
}

/** Popup offering to learn concepts whose retention is too low. */
function LearnDialog({
  concepts,
  language,
  consent,
  onLearn,
  onClose,
}: {
  concepts: { id: string; label: string; course: string; retention: number }[];
  language: VoiceLanguage;
  consent: boolean;
  onLearn: (id: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current,
      opener = document.activeElement as HTMLElement | null;
    if (dialog && !dialog.open) {
      dialog.showModal?.();
      // Focus the dialog itself so no control looks pre-selected; Tab moves into the list.
      dialog.focus();
    }
    return () => {
      dialog?.close?.();
      // Return focus to where the learner was, not to the top of the page.
      // The send button is disabled once the question is cleared, so fall back to the input.
      const usable =
        opener &&
        opener !== document.body &&
        document.contains(opener) &&
        !(opener as HTMLButtonElement).disabled;
      const target = usable ? opener : document.getElementById("ask-notes");
      target?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="product-dialog learn-dialog"
      tabIndex={-1}
      aria-labelledby="learn-dialog-title"
      aria-describedby="learn-dialog-intro"
      lang={language}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <header className="learn-dialog-head">
        <div>
          <h2 id="learn-dialog-title">{askText(language, "learnTitle")}</h2>
          <p id="learn-dialog-intro">{askText(language, "learnIntro")}</p>
        </div>
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <InterfaceIcon name="close" size={16} />
        </button>
      </header>
      <ul className="learn-dialog-list">
        {concepts.map((c) => (
          <li key={c.id}>
            <button className="learn-choice" onClick={() => onLearn(c.id)}>
              <span className="learn-choice-text">
                <span className="learn-choice-label">
                  {askText(language, "learn")} {c.label}
                </span>
                <span className="learn-choice-course">{c.course}</span>
              </span>
              <span className="retention-chip">
                <span className="retention-meter" aria-hidden="true">
                  <i
                    style={{
                      width: `max(2px, ${percent(c.retention)})`,
                      background: retentionColor(c.retention),
                    }}
                  />
                </span>
                {percent(c.retention)}
              </span>
              <InterfaceIcon name="chevron" size={15} />
            </button>
          </li>
        ))}
      </ul>
      <footer className="learn-dialog-foot">
        <small>
          {consent
            ? "Written for you by ReCall AI."
            : "Written by ReCall AI. You’ll be asked before the concept’s notes are sent to Google Gemini."}
        </small>
        <button className="btn btn-quiet btn-small" onClick={onClose}>
          {askText(language, "notNow")}
        </button>
      </footer>
    </dialog>
  );
}

/** "About to forget" answer: weak concepts per course, weakest first, compact by default. */
function ForgettingCard({
  turn,
  onLearn,
  onOpenLearn,
}: {
  turn: Extract<Turn, { kind: "forgetting" }>;
  onLearn: (id: string) => void;
  onOpenLearn: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const PER_COURSE = 3;
  const hidden = turn.groups.reduce(
    (n, g) => n + Math.max(0, g.concepts.length - PER_COURSE),
    0,
  );
  const t = (key: Parameters<typeof askText>[1]) => askText(turn.language, key);
  return (
    <section
      className="forgetting-card"
      aria-label={t("title")}
      lang={turn.language}
    >
      <header className="forgetting-head">
        <h2>{t("title")}</h2>
      </header>
      <p className="forgetting-intro">{turn.intro ?? t("intro")}</p>
      {!turn.groups.length && <p>{t("none")}</p>}
      {turn.groups.map((g) => (
        <div className="forgetting-course" key={g.courseId}>
          <h3>{g.course}</h3>
          <ul>
            {(expanded ? g.concepts : g.concepts.slice(0, PER_COURSE)).map(
              (c) => (
                <li className="forgetting-row" key={c.id}>
                  <Link
                    className="forgetting-name"
                    to={`/app/map?concept=${c.id}`}
                  >
                    {c.label}
                  </Link>
                  <span
                    className="forgetting-track"
                    role="img"
                    aria-label={`${percent(c.retention)} ${t("retention")}`}
                  >
                    <i
                      style={{
                        width: `max(3px, ${percent(c.retention)})`,
                        background: retentionColor(c.retention),
                      }}
                    />
                  </span>
                  <span className="forgetting-percent">
                    {percent(c.retention)}
                  </span>
                  <button
                    className="text-button forgetting-learn"
                    aria-label={`${t("learn")} ${c.label}`}
                    onClick={() => onLearn(c.id)}
                  >
                    {t("learn")}
                  </button>
                </li>
              ),
            )}
          </ul>
        </div>
      ))}
      {hidden > 0 && (
        <button
          className="text-button forgetting-more"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? t("showFewer")
            : t("showMore").replace("{n}", String(hidden))}
        </button>
      )}
      <div className="btn-row forgetting-actions">
        {!!turn.atRisk.length && (
          <button className="btn btn-primary btn-small" onClick={onOpenLearn}>
            {t("learnWeak")}
          </button>
        )}
        <Link className="btn btn-small" to="/app/map?risk=true">
          <InterfaceIcon name="map" size={13} />
          {t("openMap")}
        </Link>
      </div>
    </section>
  );
}

export function AskAI() {
  const { data, error } = useWorkspace(),
    [question, setQuestion] = useState(""),
    [turns, setTurns] = useState<Turn[]>([]),
    // Suggestions show until the person sends their own first message.
    [chatted, setChatted] = useState(false),
    [consent, setConsentState] = useState(storedConsent),
    [notice, setNotice] = useState(""),
    [learnPrompt, setLearnPrompt] = useState<{
      ids: string[];
      language: VoiceLanguage;
    } | null>(null),
    [studied, setStudied] = useState<string[]>([]),
    [busy, setBusy] = useState(false);
  const initialized = useRef(false),
    live = useRef(true),
    conversation = useRef<HTMLDivElement>(null),
    input = useRef<HTMLTextAreaElement>(null);
  const scope = data?.demo ? "demo" : "personal";
  const settingsLanguage = voiceLanguage(data?.preferences.language ?? "en-IN");
  // Spoken questions are transcribed by Gemini in any supported language.
  const stt = useGeminiTranscriber(
    (t) => setQuestion((q) => (q + " " + t).trim()),
    { language: settingsLanguage },
  );
  const setConsent = (value: boolean) => {
    setConsentState(value);
    try {
      if (value) localStorage.setItem(CONSENT_KEY, "1");
      else localStorage.removeItem(CONSENT_KEY);
    } catch {
      /* The choice still applies to this visit. */
    }
  };
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    if (!data || initialized.current) return;
    initialized.current = true;
    // Coming back to Ask AI in the same tab continues the conversation.
    const saved = loadChat(scope);
    if (saved) {
      setTurns(saved.turns);
      setStudied(saved.studied ?? []);
      setChatted(!!saved.chatted);
      return;
    }
    if (data.demo) {
      const question = data.concepts.find((c) => /index/i.test(c.label))
        ? "Why do too many indexes slow down inserts?"
        : `Explain ${data.concepts[0]?.label ?? "my notes"}.`;
      setTurns([answerFromNotes(question, data)]);
    }
  }, [data, scope]);
  useEffect(() => {
    if (initialized.current) saveChat(scope, { turns, studied, chatted });
  }, [turns, studied, chatted, scope]);
  useEffect(() => {
    conversation.current?.lastElementChild?.scrollIntoView?.({
      block: "nearest",
    });
  }, [turns.length]);
  // The composer grows with the question, up to a limit.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [question]);
  if (!data) return <LoadState error={error} />;

  const replace = (id: string, turn: Turn) =>
    live.current &&
    setTurns((items) => items.map((t) => (t.id === id ? turn : t)));

  const showForgetting = (
    q: string,
    language: VoiceLanguage,
    intro?: string,
    id: string = crypto.randomUUID(),
  ) => {
    const report = forgettingReport(data, q);
    const turn: Turn = {
      kind: "forgetting",
      id,
      question: q,
      language,
      intro,
      ...report,
    };
    setTurns((items) =>
      items.some((t) => t.id === id)
        ? items.map((t) => (t.id === id ? turn : t))
        : [...items, turn],
    );
    // Too-low retention: offer to learn those concepts right away.
    if (report.atRisk.length) setLearnPrompt({ ids: report.atRisk, language });
  };

  const learn = async (
    conceptId: string,
    language: VoiceLanguage,
    allowed = consent,
  ) => {
    const concept = data.concepts.find((c) => c.id === conceptId);
    // Choosing a concept always closes the popup.
    setLearnPrompt(null);
    if (!concept) return;
    // Once a weak topic is chosen, the "about to forget" card has done its job.
    setTurns((items) => items.filter((t) => t.kind !== "forgetting"));
    const id = crypto.randomUUID(),
      q = `${askText(language, "learn")} ${concept.label}`;
    if (!allowed) {
      // Ask for Gemini permission in the conversation, once per concept.
      setTurns((items) =>
        items.some((t) => t.kind === "consent" && t.conceptId === conceptId)
          ? items
          : [
              ...items,
              { kind: "consent", id, question: q, language, conceptId },
            ],
      );
      return;
    }
    setTurns((items) => [
      ...items,
      {
        kind: "pending",
        id,
        question: q,
        text: `${askText(language, "preparing")}: ${concept.label}…`,
      },
    ]);
    try {
      const pack = await requestLearnPack(
        topicContext(concept, voiceQuestion(concept.label, language), language),
        new AbortController().signal,
      );
      rememberAskStudy(concept.id, pack.practiceQuestions);
      if (!live.current) return;
      setStudied((ids) => [...new Set([...ids, concept.id])]);
      replace(id, {
        kind: "learn",
        id,
        question: q,
        language,
        conceptId,
        pack,
      });
    } catch (e) {
      replace(id, {
        kind: "error",
        id,
        question: q,
        text: (e as Error).message,
        retry: () => {
          setTurns((items) => items.filter((t) => t.id !== id));
          void learn(conceptId, language, true);
        },
      });
    }
  };

  /** ReCall AI answers from the notes when they cover the question, otherwise from general knowledge. */
  const answerWithAI = async (q: string, id: string) => {
    const language = detectLanguage(q);
    replace(id, {
      kind: "pending",
      id,
      question: q,
      text: `${askText(language, "generating")}…`,
    });
    setBusy(true);
    try {
      const notes = data.concepts
        .map((c) => ({
          c,
          score: similarity(
            q,
            `${c.label} ${c.description} ${c.keyIdeas.join(" ")}`,
          ),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
        .map(({ c }) => noteFor(data, c));
      const history = turns
        .filter(
          (t) => t.id !== id && (t.kind === "notes" || t.kind === "gemini"),
        )
        .slice(-4)
        .flatMap((t) => [
          { role: "user" as const, text: t.question.slice(0, 2000) },
          {
            role: "assistant" as const,
            text: (t as { answer: string }).answer.slice(0, 2000),
          },
        ]);
      const reply = await askAssistant(
        {
          question: q,
          general: true,
          history,
          notes,
          memory: memorySummary(data),
        },
        new AbortController().signal,
      );
      if (!live.current) return;
      if (reply.intent === "forgetting")
        showForgetting(q, reply.language, reply.answer, id);
      else
        replace(id, {
          kind: "gemini",
          id,
          question: q,
          language: reply.language,
          answer: reply.answer,
          conceptIds: reply.conceptIds,
          basis: reply.basis ?? (reply.conceptIds.length ? "notes" : "general"),
        });
    } catch (e) {
      const message = (e as Error).message,
        local = answerFromNotes(q, data);
      if (local.kind === "notes" && !local.gap) {
        // The notes still answer it, so show that instead of an error.
        replace(id, { ...local, id });
        setNotice(`${message} This answer comes from a search of your notes.`);
      } else
        replace(id, {
          kind: "error",
          id,
          question: q,
          text: message,
          retry: () => void answerWithAI(q, id),
        });
    } finally {
      if (live.current) setBusy(false);
    }
  };

  const ask = async (value = question) => {
    const q = value.trim();
    if (q.length < 2 || busy) return;
    setChatted(true);
    stt.cancel();
    setQuestion("");
    setNotice("");
    const language = detectLanguage(q);
    // Memory questions are answered instantly from the Knowledge Map, in any language.
    if (isForgettingQuestion(q)) {
      showForgetting(q, language);
      return;
    }
    if (!consent) {
      setTurns((items) => [...items, answerFromNotes(q, data)]);
      return;
    }
    const id = crypto.randomUUID();
    setTurns((items) => [
      ...items,
      { kind: "pending", id, question: q, text: "" },
    ]);
    await answerWithAI(q, id);
  };

  const newChat = () => {
    setTurns([]);
    setStudied([]);
    setChatted(false);
    setNotice("");
    setQuestion("");
    stt.cancel();
    input.current?.focus();
  };

  const conceptLabel = (id: string) =>
    data.concepts.find((c) => c.id === id)?.label ?? "this concept";
  const prompted = learnPrompt
    ? learnPrompt.ids
        .map((id) => data.concepts.find((c) => c.id === id))
        .filter((c) => !!c)
        .map((c) => ({
          id: c.id,
          label: c.label,
          course: data.courses.find((k) => k.id === c.courseId)?.name ?? "",
          retention: c.retention,
        }))
    : [];
  const weakest = [...data.concepts].sort(
    (a, b) => a.retention - b.retention,
  )[0];
  const suggestions = [
    "What concepts am I about to forget?",
    weakest ? `Explain ${weakest.label} simply` : "Compare TCP and UDP",
    "Make 5 viva questions",
    "ನಾನು ಯಾವ ಪರಿಕಲ್ಪನೆಗಳನ್ನು ಮರೆಯುತ್ತಿದ್ದೇನೆ?",
  ];

  return (
    <div className="feature-page ask-page">
      <header className="section-heading ask-header">
        <div>
          <h1>Ask AI</h1>
          <p className="lede">
            Ask about your notes or anything else, in English, ಕನ್ನಡ, हिन्दी or
            नेपाली. Answers come from your notes first.
          </p>
        </div>
        {turns.length > 0 && (
          <button className="btn btn-small ask-new-chat" onClick={newChat}>
            <InterfaceIcon name="compose" size={14} />
            New chat
          </button>
        )}
      </header>
      <div className="ask-conversation" aria-live="polite" ref={conversation}>
        {turns.length === 0 && (
          <div className="ask-empty">
            <span className="ask-response-mark" aria-hidden="true">
              ✳
            </span>
            <h2>What would you like to revise?</h2>
            <p>
              Ask a question, check what you’re about to forget, or get viva
              practice. ReCall AI uses your notes and your memory of each
              concept.
            </p>
          </div>
        )}
        {turns.map((turn) => (
          <div className="ask-turn" key={turn.id}>
            <div className="ask-question">{turn.question}</div>
            <div className="ask-response">
              <span className="ask-response-mark" aria-hidden="true">
                ✳
              </span>
              <div className="ask-response-body">
                {turn.kind === "notes" && (
                  <>
                    <p>{turn.answer}</p>
                    {turn.gap ? (
                      <div className="ask-gap-actions">
                        <div className="btn-row">
                          <button
                            className="btn btn-primary"
                            disabled={busy}
                            onClick={() => {
                              setConsent(true);
                              void answerWithAI(turn.question, turn.id);
                            }}
                          >
                            Answer with ReCall AI
                          </button>
                          <Link className="btn" to="/app/upload">
                            <InterfaceIcon name="upload" size={13} />
                            Upload notes
                          </Link>
                        </div>
                        {!consent && (
                          <small>
                            Sends your question and related notes to Google
                            Gemini.
                          </small>
                        )}
                      </div>
                    ) : (
                      <>
                        <div className="ask-answer-meta">
                          <span className="ask-source">
                            From your notes ·{" "}
                            {turn.conceptId ? (
                              <>
                                <Link
                                  to={`/app/library?concept=${turn.conceptId}`}
                                >
                                  {conceptLabel(turn.conceptId)}
                                </Link>{" "}
                                ·{" "}
                              </>
                            ) : null}
                            {turn.source}
                            {turn.page ? `, p. ${turn.page}` : ""}
                          </span>
                          <CopyButton text={turn.answer} />
                        </div>
                        <div className="btn-row ask-answer-actions">
                          {turn.conceptId && (
                            <>
                              <Link
                                className="btn"
                                to={`/app/review?concept=${turn.conceptId}&method=quiz`}
                              >
                                <InterfaceIcon name="review" size={13} />
                                Quiz me on this
                              </Link>
                              <Link
                                className="btn"
                                to={`/app/map?concept=${turn.conceptId}`}
                              >
                                <InterfaceIcon name="map" size={13} />
                                Show on map
                              </Link>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </>
                )}
                {turn.kind === "forgetting" && (
                  <ForgettingCard
                    turn={turn}
                    onLearn={(id) => void learn(id, turn.language)}
                    onOpenLearn={() =>
                      setLearnPrompt({
                        ids: turn.atRisk,
                        language: turn.language,
                      })
                    }
                  />
                )}
                {turn.kind === "gemini" && (
                  <>
                    <div
                      className="ask-gemini-answer ask-markdown"
                      lang={turn.language}
                    >
                      <ReactMarkdown
                        // Links in generated answers are not trusted.
                        components={{
                          a: ({ children }) => <span>{children}</span>,
                        }}
                      >
                        {turn.answer}
                      </ReactMarkdown>
                    </div>
                    <div className="ask-answer-meta">
                      <span className="ask-source">
                        {turn.basis === "general" ? (
                          <span className="ask-basis">
                            General knowledge · not from your notes
                          </span>
                        ) : (
                          "From your notes"
                        )}
                        {turn.conceptIds.length
                          ? turn.basis === "general"
                            ? " · related: "
                            : " · "
                          : ""}
                        {turn.conceptIds.map((id, i) => (
                          <span key={id}>
                            {i ? ", " : ""}
                            <Link to={`/app/library?concept=${id}`}>
                              {conceptLabel(id)}
                            </Link>
                          </span>
                        ))}
                      </span>
                      <CopyButton text={turn.answer} />
                    </div>
                    <div className="btn-row ask-answer-actions">
                      {turn.conceptIds[0] && (
                        <>
                          <button
                            className="btn"
                            onClick={() =>
                              void learn(turn.conceptIds[0], turn.language)
                            }
                          >
                            {askText(turn.language, "learn")}{" "}
                            {conceptLabel(turn.conceptIds[0])}
                          </button>
                          <Link
                            className="btn"
                            to={`/app/map?concept=${turn.conceptIds[0]}`}
                          >
                            <InterfaceIcon name="map" size={13} />
                            Show on map
                          </Link>
                        </>
                      )}
                    </div>
                  </>
                )}
                {turn.kind === "learn" && (
                  <div lang={turn.language}>
                    <h2 className="learn-title">
                      {conceptLabel(turn.conceptId)}
                    </h2>
                    <StudyPack pack={turn.pack} />
                    <div className="btn-row learn-actions">
                      <Link
                        className="btn btn-primary"
                        to={reviewLinkFor([turn.conceptId])}
                      >
                        <InterfaceIcon name="review" size={13} />
                        {askText(turn.language, "review")}
                      </Link>
                    </div>
                  </div>
                )}
                {turn.kind === "consent" && (
                  <div className="ask-consent-turn" lang={turn.language}>
                    <p>{askText(turn.language, "consentLearn")}</p>
                    <div className="btn-row">
                      <button
                        className="btn btn-primary btn-small"
                        onClick={() => {
                          setConsent(true);
                          setTurns((items) =>
                            items.filter((t) => t.id !== turn.id),
                          );
                          void learn(turn.conceptId, turn.language, true);
                        }}
                      >
                        {askText(turn.language, "allowLearn")}
                      </button>
                      <button
                        className="btn btn-quiet btn-small"
                        onClick={() =>
                          setTurns((items) =>
                            items.filter((t) => t.id !== turn.id),
                          )
                        }
                      >
                        {askText(turn.language, "cancel")}
                      </button>
                    </div>
                  </div>
                )}
                {turn.kind === "pending" && (
                  <p className="ask-pending" role="status">
                    <span className="spinner" aria-hidden="true" /> {turn.text}
                  </p>
                )}
                {turn.kind === "error" && (
                  <>
                    <p className="note note-error">{turn.text}</p>
                    {turn.retry && (
                      <button className="btn" onClick={turn.retry}>
                        Retry
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="ask-composer-area">
        {studied.length > 1 && (
          <div className="ask-studied" role="status">
            <span>
              {askText(settingsLanguage, "studied")}:{" "}
              <strong>
                {studied.map((id) => conceptLabel(id)).join(", ")}
              </strong>
            </span>
            <Link
              className="btn btn-primary btn-small"
              to={reviewLinkFor(studied)}
            >
              {askText(settingsLanguage, "review")} ({studied.length})
            </Link>
          </div>
        )}
        {!chatted && (
          <div className="ask-suggestions">
            {suggestions.map((s) => (
              <button key={s} onClick={() => void ask(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        <form
          className="ask-composer"
          onSubmit={(e) => {
            e.preventDefault();
            void ask();
          }}
        >
          <label className="sr-only" htmlFor="ask-notes">
            Ask about anything you’ve learned
          </label>
          <textarea
            id="ask-notes"
            ref={input}
            rows={1}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends, Shift+Enter adds a line; never send mid-composition (Kannada, Hindi input methods).
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                void ask();
              }
            }}
            placeholder="Ask about anything you’ve learned"
            enterKeyHint="send"
            disabled={stt.state === "transcribing"}
          />
          <button
            type="button"
            className={`icon-btn ${stt.state === "recording" ? "is-recording" : ""}`}
            aria-label={
              stt.state === "recording"
                ? "Stop and transcribe your question"
                : "Speak your question"
            }
            disabled={stt.state === "transcribing"}
            onClick={() => {
              if (stt.state === "recording") void stt.finish();
              else if (consent) void stt.start(true);
              else
                setNotice(
                  "Speaking a question is transcribed by ReCall AI. Turn on “Use ReCall AI” first.",
                );
            }}
          >
            <InterfaceIcon name="mic" />
          </button>
          <button
            className="btn btn-primary"
            type="submit"
            aria-label="Ask a question"
            disabled={question.trim().length < 2 || busy}
          >
            <InterfaceIcon name="send" />
          </button>
        </form>
        <div className="ask-composer-foot">
          <label className="ask-consent">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>
              <strong>Use ReCall AI</strong> for questions beyond your notes,
              answers in your language and voice.{" "}
              <small>
                Sends your question, related notes and memory estimates to
                Google Gemini.
              </small>
            </span>
          </label>
        </div>
        {stt.state === "recording" && (
          <p className="help-text" role="status">
            Listening… press the microphone again when you’re done.
          </p>
        )}
        {stt.state === "transcribing" && (
          <p className="help-text" role="status">
            ReCall AI is transcribing your question…
          </p>
        )}
        {(stt.error || notice) && (
          <p className="note note-info" role="status">
            {stt.error || notice}
          </p>
        )}
        <p className="ask-disclaimer">
          Reading an answer doesn’t count as a review. Use “Review your
          understanding” or “Quiz me” to update your memory.
        </p>
      </div>
      {learnPrompt && prompted.length > 0 && (
        <LearnDialog
          concepts={prompted}
          language={learnPrompt.language}
          consent={consent}
          onLearn={(id) => void learn(id, learnPrompt.language)}
          onClose={() => setLearnPrompt(null)}
        />
      )}
    </div>
  );
}
