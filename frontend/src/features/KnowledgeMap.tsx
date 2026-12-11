import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import { words } from "../../../shared/intelligence";
import { nextReview } from "../../../shared/memory";
import { GraphView } from "../components/GraphView";
import { Legend } from "../components/Legend";
import { NodeGlyph } from "../components/NodeGlyph";
import { InterfaceIcon } from "../components/InterfaceIcon";
import { deleteCourse, useWorkspace } from "../local/store";
import type { Workspace } from "../local/types";
import { semestersOf } from "../lib/semester";
import type { GraphResponse } from "../contracts";
import { percent, EmptyState, LoadState } from "./common";
const Map3D = lazy(() => import("./Map3D"));

class GraphBoundary extends Component<
  { children: ReactNode; onFallback: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="empty-state">
        <p>This graph view could not be opened.</p>
        <button className="btn" onClick={this.props.onFallback}>
          Use the concept list
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}

/** Confirms removing a course and everything that belongs to it. */
function RemoveCourseDialog({
  data,
  courseId,
  onClose,
  onRemoved,
}: {
  data: Workspace;
  courseId: string;
  onClose: () => void;
  onRemoved: (name: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    [chosen, setChosen] = useState(courseId),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  const course = data.courses.find((c) => c.id === chosen);
  const concepts = data.concepts.filter((c) => c.courseId === chosen),
    ids = new Set(concepts.map((c) => c.id)),
    reviews = data.reviews.filter((r) => ids.has(r.conceptId)).length;
  return (
    <dialog
      ref={ref}
      className="product-dialog remove-course-dialog"
      aria-labelledby="remove-course-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current && !busy) onClose();
      }}
    >
      <div className="remove-course-body">
        <span className="remove-course-icon" aria-hidden="true">
          <InterfaceIcon name="trash" size={18} />
        </span>
        <h2 id="remove-course-title">
          {course ? `Remove ${course.name}?` : "Remove a course"}
        </h2>
        {!courseId && (
          <label className="field">
            Course to remove
            <select
              value={chosen}
              disabled={busy}
              onChange={(e) => setChosen(e.target.value)}
            >
              <option value="">Choose a course</option>
              {data.courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <p>
          {course ? (
            <>
              This removes the course from everywhere in ReCall: its{" "}
              {concepts.length} {concepts.length === 1 ? "concept" : "concepts"}
              {reviews ? `, ${reviews} reviews` : ""}, uploaded notes, exam
              prep, voice practice and notifications. This cannot be undone.
            </>
          ) : (
            "Choose the course you want to remove from everywhere in ReCall."
          )}
        </p>
        {error && (
          <p className="note note-error" role="alert">
            {error}
          </p>
        )}
        <div className="remove-course-actions">
          <button className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            className="btn btn-danger"
            disabled={busy || !course}
            onClick={() => {
              if (!course) return;
              setBusy(true);
              setError("");
              void deleteCourse(course.id)
                .then(() => onRemoved(course.name))
                .catch((e: Error) => {
                  setError(e.message || "The course could not be removed.");
                  setBusy(false);
                });
            }}
          >
            {busy ? "Removing…" : "Remove course"}
          </button>
        </div>
      </div>
    </dialog>
  );
}

/** Uses Synapse's original hub-and-spoke canvas renderer with the ReCall workspace. */
export function KnowledgeMap({ active = true }: { active?: boolean }) {
  const { data, error } = useWorkspace();
  const [params] = useSearchParams();
  const [query, setQuery] = useState(params.get("search") ?? "");
  const [course, setCourse] = useState("");
  const [semester, setSemester] = useState("");
  const [risk, setRisk] = useState(params.get("risk") === "true");
  const [exam, setExam] = useState("");
  const [selected, setSelected] = useState<string | null>(
    params.get("concept"),
  );
  const [filters, setFilters] = useState(false);
  // null: closed; "": choose in the dialog; otherwise the course to remove.
  const [removing, setRemoving] = useState<string | null>(null);
  const [removedNote, setRemovedNote] = useState("");
  const [mode, setMode] = useState<"2d" | "3d" | "list">("2d");
  const [sizeMode, setSizeMode] = useState<"connections" | "uniform">(
    "connections",
  );
  // The map remains mounted between pages. Apply explicit navigation intents only
  // when it becomes active; ordinary sidebar navigation retains its current view.
  useEffect(() => {
    if (!active) return;
    if (params.has("search")) setQuery(params.get("search") ?? "");
    if (params.has("risk")) setRisk(params.get("risk") === "true");
    if (params.has("concept")) setSelected(params.get("concept"));
    if (params.has("course")) setCourse(params.get("course") ?? "");
  }, [active, params]);
  const graph = useMemo<GraphResponse>(() => {
    if (!data)
      return { courses: [], nodes: [], edges: [], crossCourseLinks: [] };
    const examination = data.exams.find((e) => e.id === exam);
    const allowedCourses = data.courses.filter(
      (c) =>
        (!course || c.id === course) &&
        (!semester || c.semester === semester) &&
        (!examination || examination.courseIds.includes(c.id)),
    );
    const courseIds = new Set(allowedCourses.map((c) => c.id));
    const nodes = data.concepts
      .filter(
        (c) =>
          courseIds.has(c.courseId) &&
          (!risk || c.retention < data.preferences.target) &&
          (!query || words(query).some((w) => words(c.label).includes(w))),
      )
      .map((c) => ({
        ...c,
        connectionCount: sizeMode === "uniform" ? 0 : c.connectionCount,
      }));
    const ids = new Set(nodes.map((c) => c.id));
    return {
      courses: allowedCourses.filter((c) =>
        nodes.some((n) => n.courseId === c.id),
      ),
      nodes,
      edges: data.edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
      crossCourseLinks: (data.crossCourseLinks ?? []).filter((l) =>
        l.sharedConceptIds.some((id) => ids.has(id)),
      ),
    };
  }, [data, course, semester, risk, exam, query, sizeMode]);
  useEffect(() => {
    if (selected && data && !graph.nodes.some((c) => c.id === selected))
      setSelected(null);
  }, [selected, data, graph]);
  useEffect(() => {
    if (course && data && !data.courses.some((c) => c.id === course))
      setCourse("");
  }, [course, data]);
  if (!data) return <LoadState error={error} />;
  if (!data.concepts.length)
    return (
      <EmptyState
        title="A map starts with one idea."
        description="Upload your course notes to build your first concept map."
        to="/app/upload"
        action="Add your first notes"
      />
    );
  const current = data.concepts.find((c) => c.id === selected);
  const currentCourse = data.courses.find((c) => c.id === current?.courseId);
  const source = data.sources.find((s) => s.id === current?.sourceId);
  const record = current ? data.courseImports?.[current.courseId] : undefined;
  const reviewNext = [...graph.nodes]
    .sort(
      (a, b) =>
        a.retention - b.retention || b.connectionCount - a.connectionCount,
    )
    .slice(0, 3);
  const popup = current && (
    <section className="popup" aria-label={`${current.label} details`}>
      <header className="popup-head">
        <NodeGlyph
          retention={current.retention}
          confidence={current.confidence}
          r={9}
        />
        <div className="popup-title">
          <h2>{current.label}</h2>
          <p>{currentCourse?.name}</p>
        </div>
        <button
          className="icon-btn icon-btn-small"
          onClick={() => setSelected(null)}
          aria-label="Close concept details"
        >
          <InterfaceIcon name="close" />
        </button>
      </header>
      <dl className="stats">
        <div>
          <dt>Estimated retention</dt>
          <dd>{percent(current.retention)}</dd>
        </div>
        <div>
          <dt>Assessed understanding</dt>
          <dd>
            {current.confidence === null
              ? "Not assessed"
              : percent(current.confidence)}
          </dd>
        </div>
      </dl>
      <p className="synapse-concept-summary">{current.description}</p>
      {current.parentId && (
        <p className="help-text">
          Part of{" "}
          {data.concepts.find((c) => c.id === current.parentId)?.label ??
            "a parent concept"}
        </p>
      )}
      <p className="help-text">
        {current.connectionCount} connections · Review{" "}
        {new Date(
          nextReview(
            current.lastReviewed,
            current.stability,
            current.initial,
            data.preferences.target,
          ),
        ).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
      </p>
      <p className="help-text">
        From{" "}
        <Link to={`/app/library?concept=${current.id}`}>
          {source?.name ?? "Your notes"}
          {current.page ? `, p. ${current.page}` : ""}
        </Link>
      </p>
      <div className="btn-row">
        <Link
          className="btn btn-primary"
          to={`/app/review?concept=${current.id}`}
        >
          Start recall
        </Link>
        <Link
          className="btn"
          to={`/app/review?concept=${current.id}&method=quiz`}
        >
          Quiz
        </Link>
      </div>
      <details className="synapse-source-details">
        <summary>Source, review history & connections</summary>
        <p>
          {data.reviews.filter((r) => r.conceptId === current.id).length} review
          events. Predictions are estimates.
        </p>
        <blockquote>{current.excerpt}</blockquote>
        {data.edges
          .filter((e) => e.source === current.id || e.target === current.id)
          .map((e) => {
            const other = data.concepts.find(
              (c) => c.id === (e.source === current.id ? e.target : e.source),
            );
            return (
              other && (
                <button
                  className="text-button"
                  key={other.id}
                  onClick={() => {
                    setSelected(other.id);
                    setQuery("");
                    setCourse("");
                    setSemester("");
                    setRisk(false);
                    setExam("");
                  }}
                >
                  {other.label} · {e.relationType}
                </button>
              )
            );
          })}
        {!!currentCourse?.industrySkills.length && (
          <p>
            Industry skills: {currentCourse.industrySkills.join(", ")}.{" "}
            {currentCourse.skillsSummary}
          </p>
        )}
      </details>
      {!!record?.warnings?.length && (
        <p className="note note-info">{record.warnings.join(" ")}</p>
      )}
      {(record?.sourceChars ?? 0) > (record?.usedChars ?? Infinity) && (
        <p className="note note-info">
          The map used the first 60,000 characters of these notes.
        </p>
      )}
    </section>
  );
  return (
    <div className="feature-page synapse-map">
      {removing !== null && (
        <RemoveCourseDialog
          data={data}
          courseId={removing}
          onClose={() => setRemoving(null)}
          onRemoved={(name) => {
            setRemoving(null);
            setCourse("");
            setSelected(null);
            setRemovedNote(`${name} was removed.`);
          }}
        />
      )}
      <header className="synapse-map-heading">
        <div>
          <h1>Knowledge Map</h1>
          <p>
            {graph.nodes.length} concepts · {graph.courses.length}{" "}
            {graph.courses.length === 1 ? "course" : "courses"} ·{" "}
            {graph.nodes.filter((n) => n.retention < 0.5).length} below 50%
            predicted retention
          </p>
        </div>
        <Link className="btn btn-primary" to="/app/upload">
          <InterfaceIcon name="upload" size={15} /> Upload course
        </Link>
      </header>
      <div className="synapse-map-toolbar">
        <label className="synapse-map-search">
          <InterfaceIcon name="search" size={16} />
          <input
            aria-label="Find a concept"
            type="search"
            placeholder="Find a concept"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label className="course-filter">
          <span className="sr-only">Show course</span>
          <select value={course} onChange={(e) => setCourse(e.target.value)}>
            <option value="">All courses</option>
            {data.courses
              .filter(
                (c) =>
                  c.status === "ready" &&
                  (!semester || c.semester === semester),
              )
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </label>
        <button
          className="btn remove-course-btn"
          onClick={() => setRemoving(course)}
        >
          <InterfaceIcon name="trash" size={15} /> Remove course
        </button>
        {!!semestersOf(data.courses).length && (
          <label className="course-filter">
            <span className="sr-only">Show semester</span>
            <select
              value={semester}
              onChange={(e) => {
                setSemester(e.target.value);
                setCourse("");
              }}
            >
              <option value="">All semesters</option>
              {semestersOf(data.courses).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          className={`btn${filters ? " is-on" : ""}`}
          aria-expanded={filters}
          onClick={() => setFilters((v) => !v)}
        >
          <InterfaceIcon name="filter" size={15} /> Filters
        </button>
        <div className="segmented" aria-label="Map display">
          <button
            aria-pressed={mode !== "list"}
            className={mode !== "list" ? "selected" : ""}
            onClick={() => setMode("2d")}
          >
            Map
          </button>
          <button
            aria-pressed={mode === "list"}
            className={mode === "list" ? "selected" : ""}
            onClick={() => setMode("list")}
          >
            List
          </button>
        </div>
      </div>
      {removedNote && (
        <p className="remove-course-note" role="status">
          <InterfaceIcon name="check" size={15} /> {removedNote}
          <button
            className="icon-btn"
            aria-label="Dismiss"
            onClick={() => setRemovedNote("")}
          >
            <InterfaceIcon name="close" size={14} />
          </button>
        </p>
      )}
      {filters && (
        <section className="synapse-map-filters" aria-label="Map filters">
          <label className="field">
            Examination
            <select
              aria-label="Examination"
              value={exam}
              onChange={(e) => setExam(e.target.value)}
            >
              <option value="">All examinations</option>
              {data.exams.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Node size
            <select
              aria-label="Node size"
              value={sizeMode}
              onChange={(e) => setSizeMode(e.target.value as typeof sizeMode)}
            >
              <option value="connections">Connections</option>
              <option value="uniform">Uniform</option>
            </select>
          </label>
          <label className="check-line">
            <input
              type="checkbox"
              checked={risk}
              onChange={(e) => setRisk(e.target.checked)}
            />
            Needs review
          </label>
          <button
            className="btn"
            onClick={() => setMode(mode === "3d" ? "2d" : "3d")}
          >
            {mode === "3d" ? "Use 2D map" : "Use 3D map"}
          </button>
        </section>
      )}
      {error && (
        <p role="alert" className="note note-error">
          {error} Your last loaded map remains visible.
        </p>
      )}
      {!graph.nodes.length ? (
        <div className="synapse-map-empty">
          <h2>No concepts match these filters.</h2>
          <button
            className="btn"
            onClick={() => {
              setQuery("");
              setCourse("");
              setSemester("");
              setRisk(false);
              setExam("");
            }}
          >
            Clear filters
          </button>
        </div>
      ) : mode === "list" ? (
        <div className="synapse-map-list-layout">
          <div className="concept-list">
            {graph.nodes.map((c) => (
              <button
                className={`concept-row${selected === c.id ? " is-selected" : ""}`}
                key={c.id}
                onClick={() => setSelected(c.id)}
              >
                <NodeGlyph
                  retention={c.retention}
                  confidence={c.confidence}
                  r={8}
                />
                <span>
                  <strong>{c.label}</strong>
                  <small>
                    {data.courses.find((x) => x.id === c.courseId)?.name}
                  </small>
                </span>
                <span>{percent(c.retention)} estimated</span>
                <span>
                  {c.confidence === null
                    ? "Not assessed"
                    : percent(c.confidence) + " assessed"}
                </span>
              </button>
            ))}
          </div>
          {popup && <aside>{popup}</aside>}
        </div>
      ) : (
        <section
          className="graph-stage synapse-graph-stage"
          aria-label="Course concept map"
        >
          <GraphBoundary key={mode} onFallback={() => setMode("list")}>
            {mode === "3d" ? (
              <Suspense fallback={<LoadState />}>
                <Map3D
                  graph={graph}
                  onSelect={setSelected}
                  sizeMode={sizeMode}
                />
              </Suspense>
            ) : (
              <GraphView
                graph={graph}
                selectedId={selected}
                onSelect={setSelected}
                popup={popup}
                active={active}
              />
            )}
          </GraphBoundary>
          {mode === "3d" && popup && (
            <aside className="synapse-three-popup">{popup}</aside>
          )}
          {!selected && (
            <aside
              className="review-next synapse-review-next"
              aria-label="Review next"
            >
              <h2>Review next</h2>
              <ol>
                {reviewNext.map((c) => (
                  <li key={c.id}>
                    <button
                      className="review-row"
                      onClick={() => setSelected(c.id)}
                    >
                      <NodeGlyph
                        retention={c.retention}
                        confidence={c.confidence}
                        r={5}
                      />
                      <span className="review-text">
                        <span className="review-label">{c.label}</span>
                        <span className="review-meta">
                          {percent(c.retention)} predicted retention ·{" "}
                          {c.confidence === null ? "not assessed" : "assessed"}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </aside>
          )}
          <Legend
            showCross={graph.edges.some((e) => e.isCrossCourse)}
            variant={mode}
            showSize={sizeMode === "connections"}
          />
        </section>
      )}
      <p className="synapse-map-caption">
        Drag to pan · scroll to zoom · select a concept for details. Colour =
        predicted retention, outline = assessed understanding, size =
        connections.
      </p>
      <details className="map-accessible synapse-accessible">
        <summary>Accessible concept selector</summary>
        <div className="capture-links">
          {graph.nodes.map((c) => (
            <button
              className="btn btn-small"
              key={c.id}
              onClick={() => {
                setSelected(c.id);
                setMode("list");
              }}
            >
              {c.label} ·{" "}
              {c.retention < data.preferences.target
                ? "Needs review"
                : "Estimated strong memory"}
            </button>
          ))}
        </div>
      </details>
    </div>
  );
}
