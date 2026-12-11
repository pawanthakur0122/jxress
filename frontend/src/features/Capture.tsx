import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  extract,
  similarity,
  type Candidate,
} from "../../../shared/intelligence";
import { mutate, saveKnowledge, useWorkspace } from "../local/store";
import { readSource } from "../local/ingest";
import type { Source } from "../local/types";
import { useSpeech } from "../voice/speech";
import { USE_SUPABASE } from "../config";

export function Capture({
  onDone,
  voice = false,
}: {
  onDone?: () => void;
  voice?: boolean;
}) {
  const { data, error: storageError } = useWorkspace(),
    navigate = useNavigate();
  const [text, setText] = useState(""),
    [course, setCourse] = useState(""),
    [name, setName] = useState(""),
    [source, setSource] = useState<Omit<Source, "id" | "createdAt"> | null>(
      null,
    ),
    [suggestions, setSuggestions] = useState<Candidate[]>([]),
    [excluded, setExcluded] = useState<number[]>([]),
    [relations, setRelations] = useState<{ index: number; target: string }[]>(
      [],
    ),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState(""),
    [error, setError] = useState(""),
    [ocr, setOcr] = useState(false),
    [consent, setConsent] = useState(false);
  const controller = useRef<AbortController | null>(null),
    loaded = useRef(false),
    mounted = useRef(true),
    textRef = useRef(text);
  textRef.current = text;
  const speech = useSpeech(
    (t) => setText((v) => `${v} ${t}`.trim()),
    data?.preferences.language,
    data?.preferences.playbackRate,
  );
  useEffect(() => {
    if (data && !loaded.current) {
      setText(data.draft);
      loaded.current = true;
    }
  }, [data]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
      if (loaded.current)
        void mutate((w) => {
          w.draft = textRef.current;
        }).catch(() => undefined);
    };
  }, []);
  useEffect(() => {
    if (!loaded.current) return;
    const timer = setTimeout(() => {
      void mutate((w) => {
        w.draft = text;
      }).catch((e) => setError(`Draft could not be saved: ${e.message}`));
    }, 500);
    return () => clearTimeout(timer);
  }, [text]);
  const preview = (value: string, src?: Omit<Source, "id" | "createdAt">) => {
    const candidates = extract(value, data?.concepts ?? []);
    if (src?.pages)
      for (const c of candidates)
        c.page = src.pages.find((p) =>
          p.text.includes(c.excerpt.slice(0, 80)),
        )?.page;
    setSuggestions(candidates);
    setExcluded([]);
    setSource(src ?? { name: "Pasted notes", text: value, type: "text/plain" });
    setText(value);
    setRelations([]);
    requestAnimationFrame(() => {
      const input = document.querySelector<HTMLTextAreaElement>(
        '[aria-label="Notes or editable transcript"]',
      );
      if (input) {
        input.scrollTop = 0;
        input.focus({ preventScroll: true });
      }
    });
    if (!candidates.length)
      setError(
        "Add a definition, a heading with notes, or a short explanation before previewing.",
      );
  };
  const files = async (list: File[]) => {
    if (list.length > 5) {
      setError("Choose up to five files.");
      return;
    }
    setBusy(true);
    setError("");
    controller.current = new AbortController();
    try {
      const sources = [];
      for (const file of list)
        sources.push(
          await readSource(file, {
            signal: controller.current.signal,
            ocr,
            progress: setStatus,
          }),
        );
      if (!mounted.current) return;
      const combined = sources.map((s) => s.text).join("\n\n");
      preview(combined, {
        name: sources.map((s) => s.name).join(", "),
        type: "text/plain",
        text: combined,
        pages: sources.flatMap((s) => s.pages ?? []),
      });
    } catch (e) {
      if (mounted.current)
        setError(
          (e as Error).name === "AbortError"
            ? "Import cancelled. Your draft is preserved."
            : (e as Error).message,
        );
    } finally {
      if (mounted.current) {
        setBusy(false);
        setStatus("");
      }
    }
  };
  const save = async () => {
    speech.stop();
    setBusy(true);
    setError("");
    try {
      if (!source) throw new Error("Preview your notes first.");
      const courseName =
        data?.courses.find((c) => c.id === course)?.name ?? name;
      const result = await saveKnowledge(
        courseName,
        source,
        suggestions.filter((_, i) => !excluded.includes(i)),
        course || undefined,
        relations
          .filter((r) => !excluded.includes(r.index))
          .map((r) => ({
            ...r,
            index: suggestions
              .slice(0, r.index)
              .filter((_, i) => !excluded.includes(i)).length,
          })),
      );
      if (!result.concepts.length)
        throw new Error(
          "These titles already exist in that course. Edit the existing concepts in Library.",
        );
      textRef.current = "";
      setText("");
      onDone?.();
      navigate("/app/map");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  const saveTranscript = () =>
    void mutate((w) => {
      w.captures.push({
        id: crypto.randomUUID(),
        text,
        at: new Date().toISOString(),
      });
      w.draft = "";
    })
      .then(() => {
        textRef.current = "";
        setText("");
        setSuggestions([]);
        setStatus("Saved to your capture inbox in Library.");
      })
      .catch((e) => setError(e.message));
  if (storageError)
    return (
      <p role="alert" className="note note-error">
        {storageError}
      </p>
    );
  return (
    <div className="feature-page capture-page">
      <p className="capture-eyebrow">
        {voice ? "Voice capture" : "Knowledge capture"}
      </p>
      <h1>{suggestions.length ? "Add to your map?" : "What did you learn?"}</h1>
      <label className="field capture-transcript">
        <span className="sr-only">Notes or editable transcript</span>
        <textarea
          aria-label="Notes or editable transcript"
          disabled={busy}
          rows={4}
          maxLength={150000}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setSuggestions([]);
          }}
          placeholder="Paste your notes, speak an idea, or import a file…"
        />
      </label>
      <details className="capture-tools" open={!suggestions.length}>
        <summary>Capture, import & preview</summary>
        <div className="form-stack">
          {" "}
          <label className="check-line">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            Allow browser speech recognition. Your browser may send audio to its
            speech provider. Raw audio is not stored.
          </label>
          <div className="btn-row">
            <button
              className="btn"
              onClick={() => void speech.start(consent)}
              disabled={speech.state === "listening"}
            >
              Start microphone
            </button>
            <button className="btn" onClick={speech.stop}>
              Stop microphone
            </button>
          </div>
          <div className="speech-status" role="status">
            {speech.state}
            {speech.interim && ` · ${speech.interim}`}
          </div>
          {speech.state === "listening" && (
            <canvas
              className="voice-wave"
              ref={speech.canvas}
              width={300}
              height={40}
              aria-label="Live microphone amplitude"
            />
          )}
          {speech.error && (
            <p className="note note-info" role="status">
              {speech.error}
            </p>
          )}
          <div className="import-zone">
            <label className="field">
              Or import notes
              <input
                type="file"
                multiple
                accept=".txt,.md,.pdf,.png,.jpg,.jpeg"
                disabled={busy}
                onChange={(e) => {
                  if (e.target.files?.length) void files([...e.target.files]);
                  e.target.value = "";
                }}
              />
            </label>
            <p className="help-text">
              Up to 5 files, 10 MB each. PDFs up to 50 pages. Text and PDF
              extraction stay on this device.
            </p>
          </div>
          <label className="check-line">
            <input
              type="checkbox"
              checked={ocr}
              onChange={(e) => setOcr(e.target.checked)}
            />
            Enable image/scanned-PDF OCR. Downloads the English OCR engine and
            language files on first use; notes are processed locally. Offline
            use needs those files cached.
          </label>
          <div className="btn-row">
            <button
              className="btn btn-primary"
              disabled={busy || text.trim().length < 12}
              onClick={() => {
                setError("");
                speech.stop();
                preview(text);
              }}
            >
              Preview concepts
            </button>
          </div>
          <p className="help-text">
            {USE_SUPABASE
              ? "Your draft is saved to your account. Check extracted concepts before confirming."
              : "Your draft stays on this device. Check extracted concepts before saving."}
          </p>
        </div>
      </details>
      <section className="capture-preview" aria-label="Concept preview">
        <div className="capture-concepts-heading">
          <h2>Concepts</h2>
          <select
            aria-label="Course"
            value={course}
            onChange={(e) => setCourse(e.target.value)}
          >
            <option value="">Create a course</option>
            {data?.courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        {!course && (
          <label className="field">
            New course name
            <input
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Database Management Systems"
            />
          </label>
        )}
        {!suggestions.length && (
          <p className="empty-copy">
            Preview your notes to choose what to remember.
          </p>
        )}
        {suggestions.map((c, i) => {
          const related = (data?.concepts ?? [])
            .filter(
              (n) =>
                !c.duplicateId &&
                similarity(n.description, c.description) > 0.28,
            )
            .slice(0, 3);
          return (
            <article className="capture-candidate" key={i}>
              <div className="capture-candidate-heading">
                <input
                  type="checkbox"
                  aria-label={`Include ${c.title}`}
                  checked={!excluded.includes(i)}
                  onChange={(e) =>
                    setExcluded((list) =>
                      e.target.checked
                        ? list.filter((x) => x !== i)
                        : [...list, i],
                    )
                  }
                />
                <input
                  aria-label="Concept title"
                  value={c.title}
                  maxLength={100}
                  onChange={(e) =>
                    setSuggestions((list) =>
                      list.map((x, j) =>
                        j === i ? { ...x, title: e.target.value } : x,
                      ),
                    )
                  }
                />
                <span className="candidate-status">
                  {c.duplicateId ? "Possible duplicate" : "New"}
                </span>
              </div>
              <details>
                <summary>
                  {c.description.slice(0, 110)}
                  {c.description.length > 110 ? "…" : ""}
                </summary>
                <label className="field">
                  Description
                  <textarea
                    aria-label="Description"
                    rows={3}
                    value={c.description}
                    onChange={(e) =>
                      setSuggestions((list) =>
                        list.map((x, j) =>
                          j === i
                            ? {
                                ...x,
                                description: e.target.value,
                                keyIdeas: e.target.value
                                  .split(/(?<=[.!?])\s+/)
                                  .filter(Boolean)
                                  .slice(0, 5),
                              }
                            : x,
                        ),
                      )
                    }
                  />
                </label>
                <p className="help-text">
                  Source: {source?.name}
                  {c.page ? ` · page ${c.page}` : ""}
                </p>
                {related.map((n) => (
                  <label className="check-line" key={n.id}>
                    <input
                      type="checkbox"
                      checked={relations.some(
                        (r) => r.index === i && r.target === n.id,
                      )}
                      onChange={(e) =>
                        setRelations((list) =>
                          e.target.checked
                            ? [...list, { index: i, target: n.id }]
                            : list.filter(
                                (r) => !(r.index === i && r.target === n.id),
                              ),
                        )
                      }
                    />
                    Confirm related to “{n.label}” (shared source terms; verify
                    this suggestion)
                  </label>
                ))}
              </details>
            </article>
          );
        })}
        {relations.filter((r) => !excluded.includes(r.index)).length > 0 && (
          <div className="capture-connections">
            <h2>Connections</h2>
            <svg
              viewBox="0 0 680 100"
              role="img"
              aria-label="Confirmed connections to your existing concepts"
            >
              {relations
                .filter((r) => !excluded.includes(r.index))
                .map((r, i) => (
                  <g key={i}>
                    <line
                      x1="165"
                      x2="475"
                      y1={25 + i * 25}
                      y2={25 + i * 25}
                      stroke="var(--accent)"
                      strokeDasharray="4 4"
                    />
                    <circle
                      cx="165"
                      cy={25 + i * 25}
                      r="5"
                      fill="var(--accent)"
                    />
                    <circle
                      cx="475"
                      cy={25 + i * 25}
                      r="5"
                      fill="var(--accent)"
                    />
                    <text
                      x="150"
                      y={29 + i * 25}
                      textAnchor="end"
                      fill="var(--text)"
                      fontSize="11"
                    >
                      {suggestions[r.index]?.title.slice(0, 23)}
                    </text>
                    <text
                      x="490"
                      y={29 + i * 25}
                      fill="var(--text)"
                      fontSize="11"
                    >
                      {data?.concepts
                        .find((c) => c.id === r.target)
                        ?.label.slice(0, 23)}
                    </text>
                  </g>
                ))}
            </svg>
          </div>
        )}
        <div className="btn-row capture-save-actions">
          {suggestions.length > 0 && (
            <button
              className="btn btn-primary"
              aria-label="Confirm and save concepts"
              disabled={
                busy ||
                (!course && !name.trim()) ||
                excluded.length === suggestions.length
              }
              onClick={() => void save()}
            >
              Save {suggestions.length - excluded.length} concepts
            </button>
          )}
          <button
            className="btn btn-quiet"
            aria-label="Save to inbox"
            disabled={!text.trim() || busy}
            onClick={saveTranscript}
          >
            Save transcript only
          </button>
        </div>
      </section>
      {busy && (
        <p role="status">
          <span className="spinner" /> {status || "Saving…"}{" "}
          <button
            className="text-button"
            onClick={() => controller.current?.abort()}
          >
            Cancel import
          </button>
        </p>
      )}
      {!busy && status && <p role="status">{status}</p>}
      {error && (
        <p className="note note-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
