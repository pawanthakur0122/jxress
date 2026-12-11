import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { similarity } from "../../../shared/intelligence";
import { useWorkspace, mutate } from "../local/store";
import type { Workspace } from "../local/types";
import { useSpeech } from "../voice/speech";
import { InterfaceIcon } from "../components/InterfaceIcon";
import { LoadState, percent } from "./common";
import { shortCourse } from "./presentation";
interface Turn {
  id: string;
  question: string;
  answer: string;
  conceptId?: string;
  source?: string;
  page?: number;
  gap: boolean;
}
function answerFromNotes(question: string, data: Workspace): Turn {
  const turn: Turn = {
    id: crypto.randomUUID(),
    question,
    answer: "",
    gap: false,
  };
  if (/\b(fading|forget|weakest)\b/i.test(question)) {
    const course = data.courses.find((c) =>
      question.toLowerCase().includes(shortCourse(c.name).toLowerCase()),
    );
    const nodes = data.concepts
      .filter(
        (c) =>
          (!course || c.courseId === course.id) &&
          c.retention < data.preferences.target,
      )
      .sort((a, b) => a.retention - b.retention)
      .slice(0, 5);
    return {
      ...turn,
      answer: nodes.length
        ? nodes
            .map(
              (c) => `${c.label} — ${percent(c.retention)} estimated retention`,
            )
            .join("\n")
        : "No concepts are currently estimated below your review target.",
      conceptId: nodes[0]?.id,
      source: "Your current memory estimates",
    };
  }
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
  const ranked = data.concepts
    .map((c) => ({
      concept: c,
      score: similarity(question, c.label + " " + c.description),
    }))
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
        "Your notes don’t cover this question closely enough to give a source-backed answer." +
        (gap
          ? ` A related question appeared in ${gap.year} (${gap.marks} marks).`
          : "") +
        " Add the relevant source material and I can help you find it.",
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
export function AskAI() {
  const { data, error } = useWorkspace(),
    [question, setQuestion] = useState(""),
    [turns, setTurns] = useState<Turn[]>([]),
    [general, setGeneral] = useState(false),
    [consent, setConsent] = useState(false),
    [voiceOptions, setVoiceOptions] = useState(false),
    [notice, setNotice] = useState("");
  const initialized = useRef(false);
  const speech = useSpeech(
    (t) => setQuestion((q) => (q + " " + t).trim()),
    data?.preferences.language,
    data?.preferences.playbackRate,
  );
  useEffect(() => {
    if (!data || initialized.current) return;
    initialized.current = true;
    if (data.demo) {
      const question = data.concepts.find((c) => /index/i.test(c.label))
        ? "Why do too many indexes slow down inserts?"
        : `Explain ${data.concepts[0]?.label ?? "my notes"}.`;
      const initial = [answerFromNotes(question, data)];
      const gap = data.questions.find((q) => !q.conceptId);
      if (gap) initial.push(answerFromNotes(gap.text, data));
      setTurns(initial);
    }
  }, [data]);
  if (!data) return <LoadState error={error} />;
  const ask = (value = question) => {
    if (value.trim().length < 3) return;
    speech.stop();
    setTurns((items) => [...items, answerFromNotes(value.trim(), data)]);
    setQuestion("");
  };
  return (
    <div className="feature-page ask-page">
      <header className="section-heading ask-header">
        <div>
          <h1>Ask AI</h1>
          <p className="lede">
            Answers come from your notes first, with the source shown.
          </p>
        </div>
        <div className="segmented" aria-label="Answer sources">
          <button
            className={!general ? "selected" : ""}
            aria-pressed={!general}
            onClick={() => setGeneral(false)}
          >
            My notes
          </button>
          <button
            className={general ? "selected" : ""}
            aria-pressed={general}
            onClick={() => setGeneral(true)}
          >
            Notes + general
          </button>
        </div>
      </header>
      {general && (
        <p className="help-text">
          General answers aren’t available in this local workspace. Your notes
          remain searchable; no unverified general answer will be added.
        </p>
      )}
      <div className="ask-conversation" aria-live="polite">
        {turns.map((turn) => (
          <div className="ask-turn" key={turn.id}>
            <div className="ask-question">{turn.question}</div>
            <div className="ask-response">
              <span className="ask-response-mark" aria-hidden="true">
                ✳
              </span>
              <div>
                <p>{turn.answer}</p>
                <span className="ask-source">
                  From{" "}
                  {turn.conceptId ? (
                    <>
                      <Link to={`/app/library?concept=${turn.conceptId}`}>
                        {
                          data.concepts.find((c) => c.id === turn.conceptId)
                            ?.label
                        }
                      </Link>{" "}
                      ·{" "}
                    </>
                  ) : null}
                  {turn.source}
                  {turn.page ? `, p. ${turn.page}` : ""}
                </span>
                <div className="btn-row">
                  {turn.conceptId ? (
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
                  ) : (
                    <>
                      <button
                        className="btn"
                        onClick={() =>
                          void mutate((w) => {
                            w.draft = turn.question;
                          })
                            .then(() => location.assign("/app/upload"))
                            .catch((e) => setNotice(e.message))
                        }
                      >
                        <InterfaceIcon name="plus" size={13} />
                        Add as concept
                      </button>
                      <Link className="btn" to="/app/upload">
                        <InterfaceIcon name="upload" size={13} />
                        Upload notes
                      </Link>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="ask-composer-area">
        <div className="ask-suggestions">
          {[
            "What’s fading in DBMS?",
            "Compare TCP and UDP",
            "Make 5 viva questions",
          ].map((s) => (
            <button key={s} onClick={() => ask(s)}>
              {s}
            </button>
          ))}
        </div>
        <form
          className="ask-composer"
          onSubmit={(e) => {
            e.preventDefault();
            ask();
          }}
        >
          <label className="sr-only" htmlFor="ask-notes">
            Ask about anything you’ve learned
          </label>
          <input
            id="ask-notes"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about anything you’ve learned"
          />
          <button
            type="button"
            className="icon-btn"
            aria-label="Speak your question"
            onClick={() => {
              if (consent) void speech.start(true);
              else setVoiceOptions((v) => !v);
            }}
          >
            <InterfaceIcon name="mic" />
          </button>
          <button
            className="btn btn-primary"
            type="submit"
            aria-label="Ask a question"
            disabled={question.trim().length < 3}
          >
            <InterfaceIcon name="send" />
          </button>
        </form>
        {voiceOptions && (
          <div className="form-stack">
            <label className="check-line">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              Allow browser speech recognition. Audio may be processed by your
              browser’s provider.
            </label>
            <div className="btn-row">
              <button
                className="btn btn-small"
                onClick={() => void speech.start(consent)}
              >
                Start microphone
              </button>
              <button className="btn btn-small" onClick={speech.stop}>
                Stop microphone
              </button>
            </div>
          </div>
        )}
        {(speech.error || notice) && (
          <p className="note note-info" role="status">
            {speech.error || notice}
          </p>
        )}
        <p className="ask-disclaimer">
          Reading an answer doesn’t count as a review. Use “Quiz me” to update
          your memory. Answers shown here use local source retrieval.
        </p>
      </div>
    </div>
  );
}
