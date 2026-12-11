import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { InterfaceIcon } from "../components/InterfaceIcon";
import { PAPER_MAX_PDF_BYTES, PAPER_MAX_TEXT } from "../../../shared/paper";
import { mutate, useWorkspace } from "../local/store";
import { readSource } from "../local/ingest";
import { analyzePaper } from "../voice/api";
import {
  STATUS_LABEL,
  applyPaper,
  paperStatus,
  placeConcept,
  undoPaper,
  type AppliedPaper,
  type PaperRow,
  type PaperStatus,
} from "../lib/paper";
import { percent } from "./common";

const CONSENT_KEY = "recall.paper.gemini";
const storedConsent = () => {
  try {
    return localStorage.getItem(CONSENT_KEY) === "1";
  } catch {
    return false;
  }
};
const isPdf = (file: File) =>
  file.type === "application/pdf" || /\.pdf$/i.test(file.name);

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(new Error("The PDF could not be read."));
    reader.readAsDataURL(file);
  });
}

type Status = PaperStatus | "new";
const TONE: Record<Status, string> = {
  new: "now",
  now: "now",
  soon: "soon",
  strong: "strong",
};

/** Upload a question paper: ReCall AI finds its concepts, fills gaps in the map and says what to revise. */
export function PaperCheck({ defaultCourseId }: { defaultCourseId?: string }) {
  const { data } = useWorkspace(),
    [consent, setConsentState] = useState(storedConsent),
    [year, setYear] = useState(new Date().getFullYear() - 1),
    [stage, setStage] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [applied, setApplied] = useState<AppliedPaper | null>(null),
    [placing, setPlacing] = useState<Record<string, string>>({}),
    [dragging, setDragging] = useState(false);
  const abort = useRef<AbortController | null>(null),
    input = useRef<HTMLInputElement>(null);
  useEffect(() => () => abort.current?.abort(), []);
  if (!data) return null;

  const setConsent = (value: boolean) => {
    setConsentState(value);
    try {
      if (value) localStorage.setItem(CONSENT_KEY, "1");
      else localStorage.removeItem(CONSENT_KEY);
    } catch {
      /* The choice still applies to this visit. */
    }
  };

  const check = async (file: File) => {
    setError("");
    setNotice("");
    if (!consent) {
      setError("Tick “Use ReCall AI to read the paper” first.");
      return;
    }
    if (file.size > PAPER_MAX_PDF_BYTES) {
      setError("This paper is too large. Upload a PDF under 8 MB.");
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    const name = `${file.name.replace(/\.[a-z0-9]+$/i, "")} (${year})`.slice(
      0,
      200,
    );
    try {
      setStage("Reading the paper…");
      let text = "";
      try {
        text = (
          await readSource(file, {
            signal: controller.signal,
            ocr: false,
            progress: () => undefined,
          })
        ).text;
      } catch (e) {
        if (controller.signal.aborted) throw e;
        // Scanned papers have no text layer; ReCall AI reads the PDF itself.
        if (!isPdf(file) || /valid PDF header/i.test((e as Error).message))
          throw e;
      }
      const pdf =
        text.trim().length < 80 && isPdf(file)
          ? await toBase64(file)
          : undefined;
      if (!pdf && text.trim().length < 20)
        throw new Error("No questions could be read from this file.");
      setStage("ReCall AI is finding the concepts in this paper…");
      const analysis = await analyzePaper(
        {
          name,
          text: pdf ? "" : text.slice(0, PAPER_MAX_TEXT),
          pdf,
          courses: data.courses.map((c) => ({ id: c.id, name: c.name })),
          concepts: data.concepts.slice(0, 800).map((c) => ({
            id: c.id,
            title: c.label,
            courseId: c.courseId,
          })),
        },
        controller.signal,
      );
      if (!analysis.concepts.length)
        throw new Error(
          "ReCall AI found no exam questions in this file. Check that it is a question paper.",
        );
      const result = await mutate((w) =>
        applyPaper(w, analysis, { name, text, year }),
      );
      setApplied(result);
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      setStage("");
    }
  };

  const pick = (files: FileList | null) => {
    const file = files?.[0];
    if (file) void check(file);
  };

  const rows = applied?.rows ?? [];
  const view = rows.map((row) => {
    const concept = row.conceptId
      ? data.concepts.find((c) => c.id === row.conceptId)
      : undefined;
    const status: Status | null = !concept
      ? null
      : row.isNew
        ? "new"
        : paperStatus(concept.retention);
    return { row, concept, status };
  });
  const toRevise = view
      .filter((v) => v.status === "now" || v.status === "soon")
      .sort((a, b) => a.concept!.retention - b.concept!.retention),
    added = view.filter((v) => v.status === "new"),
    fine = view.filter((v) => v.status === "strong"),
    unplaced = view.filter((v) => !v.concept);
  const courseName = (id: string | null) =>
    data.courses.find((c) => c.id === id)?.name ?? "";
  const questionsLabel = (row: PaperRow) => {
    const n = row.source.questions.length,
      marks = row.source.questions.reduce((s, q) => s + (q.marks ?? 0), 0);
    return `${n} question${n === 1 ? "" : "s"}${marks ? ` · ${marks} marks` : ""}`;
  };
  const reviseIds = [...added, ...toRevise].map((v) => v.concept!.id);

  const line = ({ row, concept, status }: (typeof view)[number]) => (
    <li className="paper-row" key={row.key}>
      <i className={`paper-dot ${TONE[status!]}`} aria-hidden="true" />
      <span className="paper-row-text">
        <Link to={`/app/map?concept=${concept!.id}`}>{concept!.label}</Link>
        <small title={row.source.questions.map((q) => q.text).join("\n")}>
          {courseName(concept!.courseId)} · {questionsLabel(row)}
        </small>
      </span>
      <span className={`paper-status ${TONE[status!]}`}>
        {status === "new"
          ? "New · learn it"
          : `${STATUS_LABEL[status as PaperStatus]} · ${percent(concept!.retention)}`}
      </span>
      {status === "strong" && (
        <span className="paper-row-spacer" aria-hidden="true" />
      )}
      {status !== "strong" && (
        <Link
          className="btn btn-small"
          to={`/app/review?concept=${concept!.id}`}
          aria-label={`Revise ${concept!.label}`}
        >
          Revise
        </Link>
      )}
    </li>
  );

  return (
    <section className="paper-check" aria-labelledby="paper-check-title">
      <div className="paper-check-head">
        <div>
          <p className="recall-section-index">QUESTION PAPER</p>
          <h2 id="paper-check-title">Check a question paper</h2>
          <p className="paper-check-lede">
            Upload a past or model paper. ReCall AI finds the concepts it tests,
            adds missing ones to your courses and tells you what to revise.
          </p>
        </div>
        {applied && (
          <div className="paper-check-actions">
            <button
              className="btn btn-small btn-quiet"
              onClick={() =>
                void mutate((w) => undoPaper(w, applied))
                  .then(() => {
                    setApplied(null);
                    setNotice(
                      "Undone. Concepts and questions from this paper were removed.",
                    );
                  })
                  .catch((e) => setError(e.message))
              }
            >
              Undo
            </button>
            <button
              className="btn btn-small"
              onClick={() => {
                setApplied(null);
                setNotice("");
              }}
            >
              Check another paper
            </button>
          </div>
        )}
      </div>

      {!applied && (
        <>
          <label
            className={`paper-drop${dragging ? " is-dragging" : ""}${stage ? " is-busy" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (!stage) pick(e.dataTransfer.files);
            }}
          >
            <input
              ref={input}
              className="sr-only"
              type="file"
              accept=".pdf,application/pdf,.txt,.md"
              aria-label="Question paper (PDF)"
              disabled={!!stage}
              onChange={(e) => {
                pick(e.target.files);
                e.target.value = "";
              }}
            />
            {stage ? (
              <span className="paper-drop-copy" role="status">
                <span className="spinner" aria-hidden="true" />
                {stage}
              </span>
            ) : (
              <span className="paper-drop-copy">
                <InterfaceIcon name="upload" size={18} />
                <span>
                  <strong>Choose a PDF</strong> or drop it here
                  <small>Text or scanned · up to 8 MB</small>
                </span>
              </span>
            )}
          </label>
          <div className="paper-check-options">
            <label className="paper-year">
              Exam year
              <input
                type="number"
                min={1950}
                max={new Date().getFullYear()}
                value={year}
                onChange={(e) => setYear(Number(e.target.value) || year)}
              />
            </label>
            <label className="paper-consent">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                <strong>Use ReCall AI to read the paper.</strong>{" "}
                <small>
                  Sends the paper and your course and concept names to Google
                  Gemini.
                </small>
              </span>
            </label>
            {stage && (
              <button
                className="btn btn-small btn-quiet"
                onClick={() => abort.current?.abort()}
              >
                Cancel
              </button>
            )}
          </div>
        </>
      )}

      {applied && (
        <div className="paper-results">
          <p className="paper-summary" role="status">
            <strong>{rows.length}</strong> concepts in {applied.name}
            {" · "}
            <span className="now">{added.length} added to your map</span>
            {" · "}
            <span className="soon">{toRevise.length} to revise</span>
            {" · "}
            <span className="strong">{fine.length} fine</span>
          </p>
          {(added.length > 0 || toRevise.length > 0) && (
            <div className="paper-group">
              <div className="paper-group-head">
                <h3>Revise before the exam</h3>
                <Link
                  className="btn btn-primary btn-small"
                  to={`/app/review?concepts=${reviseIds.join(",")}`}
                >
                  Revise all {reviseIds.length}
                </Link>
              </div>
              <ul>
                {added.map(line)}
                {toRevise.map(line)}
              </ul>
            </div>
          )}
          {fine.length > 0 && (
            <div className="paper-group">
              <div className="paper-group-head">
                <h3>No need to revise</h3>
              </div>
              <ul>{fine.map(line)}</ul>
            </div>
          )}
          {unplaced.length > 0 && (
            <div className="paper-group">
              <div className="paper-group-head">
                <h3>Not in any of your courses</h3>
              </div>
              <ul>
                {unplaced.map(({ row }) => (
                  <li className="paper-row" key={row.key}>
                    <i className="paper-dot muted" aria-hidden="true" />
                    <span className="paper-row-text">
                      <strong>{row.title}</strong>
                      <small>{questionsLabel(row)}</small>
                    </span>
                    <select
                      aria-label={`Course for ${row.title}`}
                      value={
                        placing[row.key] ??
                        defaultCourseId ??
                        data.courses[0]?.id
                      }
                      onChange={(e) =>
                        setPlacing((p) => ({ ...p, [row.key]: e.target.value }))
                      }
                    >
                      {data.courses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <button
                      className="btn btn-small"
                      onClick={() =>
                        void mutate((w) =>
                          placeConcept(
                            w,
                            applied,
                            row.key,
                            placing[row.key] ??
                              defaultCourseId ??
                              data.courses[0].id,
                            year,
                          ),
                        )
                          .then(setApplied)
                          .catch((e) => setError(e.message))
                      }
                    >
                      Add to map
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="help-text">
            Concepts are matched by ReCall AI. Questions are saved as past-paper
            evidence, so your plan ranks them higher. New concepts start at 0%
            until you review them.
          </p>
        </div>
      )}
      {error && (
        <p className="note note-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="note note-info" role="status">
          {notice}
        </p>
      )}
    </section>
  );
}
