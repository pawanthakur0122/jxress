import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ALLOWED_UPLOAD_TYPES,
  MAX_FILES_PER_COURSE,
  MAX_SEMESTER_LENGTH,
  MAX_UPLOAD_BYTES,
} from "../contracts";
import { contentTypeOf } from "../api/types";
import { readSource } from "../local/ingest";
import { useWorkspace } from "../local/store";
import {
  checkCourseImport,
  finishCourseImport,
  startCourseImport,
  retryCourseImport,
  uploadCourseFiles,
} from "../local/courseImport";
import { semesterOptions } from "../lib/semester";
import { LoadState } from "./common";

export function CourseUpload() {
  const { data, error: storageError } = useWorkspace();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [semester, setSemester] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  const [stage, setStage] = useState("");
  const [phase, setPhase] = useState<"form" | "uploading" | "processing">(
    "form",
  );
  const busy = phase !== "form";
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
    };
  }, []);
  if (!data) return <LoadState error={storageError} />;
  const addFiles = (incoming: File[]) => {
    let message = "";
    const next = [...files];
    for (const file of incoming) {
      if (!ALLOWED_UPLOAD_TYPES.notes.includes(contentTypeOf(file)))
        message =
          "That file type isn't supported. Use PDF, PNG, JPG, TXT or MD.";
      else if (!file.size || file.size > MAX_UPLOAD_BYTES)
        message = "Choose a nonempty file up to 10 MB.";
      else if (next.some((f) => f.name === file.name && f.size === file.size))
        continue;
      else if (next.length >= MAX_FILES_PER_COURSE)
        message = "You can add up to 5 files.";
      else next.push(file);
    }
    setFiles(next);
    setError(message);
  };
  async function run(
    resume?:
      { courseId: string; jobId: string } | { courseId: string; retry: true },
  ) {
    setError("");
    setPhase(resume ? "processing" : "uploading");
    controller.current = new AbortController();
    const signal = controller.current.signal;
    const progress = (message: string) => {
      if (mounted.current) setStage(message);
    };
    try {
      let job: { courseId: string; jobId: string } | undefined;
      if (resume && "retry" in resume) {
        progress("Retrying the saved course notes");
        await checkCourseImport(signal);
        job = await retryCourseImport(resume.courseId, signal);
      } else job = resume;
      if (!job) {
        progress("Checking Gemini course processor");
        const config = await checkCourseImport(signal);
        const sources =
          config.textProvider === "textract"
            ? await uploadCourseFiles(files, signal, progress)
            : await Promise.all(
                files.map((file) =>
                  readSource(file, {
                    signal: AbortSignal.any([
                      signal,
                      AbortSignal.timeout(100_000),
                    ]),
                    ocr: true,
                    allowShort: true,
                    progress,
                  }),
                ),
              );
        signal.throwIfAborted();
        if (
          config.textProvider !== "textract" &&
          sources
            .map((s) => s.text.trim())
            .filter(Boolean)
            .join("\n\n").length < 200
        )
          throw new Error(
            "We could not find enough readable text in those files to build a concept map. Try clearer or longer notes (at least 200 characters).",
          );
        progress("Sending the course notes for concept extraction");
        job = await startCourseImport(
          name.trim(),
          semester.trim().replace(/\s+/g, " "),
          sources,
          signal,
        );
      }
      setPhase("processing");
      await finishCourseImport(job.courseId, job.jobId, signal, progress);
      if (mounted.current) navigate("/app/map", { replace: true });
    } catch (e) {
      if (mounted.current)
        setError(
          signal.aborted
            ? "Stopped waiting. If processing already started, use Resume processing below."
            : e instanceof Error
              ? e.message
              : "Course processing failed. Please retry.",
        );
    } finally {
      if (mounted.current) {
        setPhase("form");
        setStage("");
      }
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError("Enter a course name.");
    if (!files.length) return setError("Add at least one file.");
    void run();
  }
  const pending = data.courses.filter(
    (c) => c.status === "processing" && data.courseImports?.[c.id]?.jobId,
  );
  return (
    <div className="feature-page page narrow course-upload-page synapse-upload">
      <h1>Upload a course</h1>
      {!data.courses.length && (
        <p className="lede">
          Add your notes and ReCall will build the concept map. Typed or
          handwritten, PDF or photo.
        </p>
      )}
      {phase === "processing" ? (
        <section className="processing" role="status" aria-live="polite">
          <span className="spinner spinner-large" aria-hidden="true" />
          <h2>Building your map</h2>
          <p>
            Reading your notes and finding the concepts can take a minute or
            two.
          </p>
          <p>{stage}</p>
          <p className="help-text">
            Reading the files, finding concepts and comparing courses can take a
            few minutes. Keep the local processing server running.
          </p>
          <button className="btn" onClick={() => controller.current?.abort()}>
            Stop waiting
          </button>
        </section>
      ) : (
        <form className="upload-form" onSubmit={submit} noValidate>
          <label className="field">
            Course name
            <input
              disabled={busy}
              required
              maxLength={80}
              placeholder="e.g. C programming"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="field">
            <label htmlFor="semester-input">
              Semester <span className="optional">(optional)</span>
            </label>
            <input
              id="semester-input"
              disabled={busy}
              maxLength={MAX_SEMESTER_LENGTH}
              placeholder="e.g. Fall 2026"
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              autoComplete="off"
            />
            <div
              className="chips"
              role="group"
              aria-label="Suggested semesters"
            >
              {semesterOptions(data.courses).map((s) => (
                <button
                  key={s}
                  className={`chip${semester === s ? " is-on" : ""}`}
                  type="button"
                  disabled={busy}
                  aria-pressed={semester === s}
                  onClick={() => setSemester(semester === s ? "" : s)}
                >
                  {s}
                </button>
              ))}
            </div>
            <span className="field-hint">
              Upload every class from a term under the same semester, then
              filter your map by it.
            </span>
          </div>
          <div
            className={`dropzone${dragging ? " is-dragging" : ""}${busy ? " is-disabled" : ""}`}
            role="group"
            aria-label="Click to upload or drag files here"
            onClick={() => {
              if (!busy) input.current?.click();
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (!busy) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (!busy) addFiles([...e.dataTransfer.files]);
            }}
          >
            <svg
              className="folder"
              width="44"
              height="44"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.2l2 2.2h8.8A1.5 1.5 0 0 1 21 8.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11Z" />
              <path
                d="M12 16v-5M9.8 13l2.2-2.2 2.2 2.2"
                strokeLinecap="round"
              />
            </svg>
            <p className="dz-main">Click to upload or drag files here</p>
            <p className="dz-sub">
              PDF, PNG, JPG, TXT or MD · up to 5 files, 10 MB each
            </p>
            <button
              className="btn btn-small"
              disabled={busy}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                input.current?.click();
              }}
            >
              Choose File
            </button>
            <input
              ref={input}
              disabled={busy}
              aria-label="Course files"
              type="file"
              multiple
              hidden
              accept=".pdf,.png,.jpg,.jpeg,.txt,.md"
              onChange={(e) => {
                addFiles([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
          </div>
          {!!files.length && (
            <ul className="file-list">
              {files.map((file) => (
                <li key={file.name + file.size}>
                  <span className="file-name">{file.name}</span>
                  <span>{(file.size / 1024 / 1024).toFixed(1)} MB</span>
                  <button
                    type="button"
                    disabled={busy}
                    className="icon-btn icon-btn-small"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => setFiles(files.filter((f) => f !== file))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="field-hint">
            Build my map sends the extracted notes and existing course summaries
            to Gemini. PDFs are limited to 50 pages.{" "}
            <Link to="/privacy">How your notes are processed</Link>
          </p>
          <button
            className="btn btn-primary btn-large"
            type="submit"
            disabled={busy}
          >
            {phase === "uploading"
              ? stage.startsWith("Uploading ")
                ? stage.replace(" to S3", "…")
                : "Reading your files…"
              : "Build my map"}
          </button>
          {phase === "uploading" && (
            <p role="status" className="field-hint">
              {stage}
            </p>
          )}
        </form>
      )}
      {!busy && (
        <p className="synapse-manual-link">
          <Link to="/app/notes">
            Paste notes or add concepts manually instead
          </Link>
        </p>
      )}
      {error && (
        <p className="note note-error" role="alert">
          {error}
        </p>
      )}
      {!!pending.length && (
        <section className="panel form-stack">
          <h2>Courses being processed</h2>
          {pending.map((course) => (
            <div key={course.id}>
              <span>{course.name}</span>{" "}
              <button
                disabled={busy}
                className="btn"
                onClick={() =>
                  void run({
                    courseId: course.id,
                    jobId: data.courseImports![course.id].jobId!,
                  })
                }
              >
                Resume processing
              </button>
            </div>
          ))}
        </section>
      )}
      {data.courses.some((c) => c.status === "failed") && (
        <section className="panel synapse-import-history">
          <h2>Failed imports</h2>
          {data.courses
            .filter((c) => c.status === "failed")
            .map((c) => (
              <div key={c.id}>
                <p>
                  <strong>{c.name}</strong>: {c.error}
                </p>
                {!!data.courseImports?.[c.id]?.sourceIds.length && (
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() => void run({ courseId: c.id, retry: true })}
                  >
                    Retry import: {c.name}
                  </button>
                )}
              </div>
            ))}
        </section>
      )}
      <p className="synapse-credit">
        Upload interface and processing adapted from{" "}
        <a
          href="https://github.com/Ojas-Patil26/synapse"
          target="_blank"
          rel="noreferrer"
        >
          Synapse by Ojas Patil
        </a>
        .
      </p>
    </div>
  );
}
