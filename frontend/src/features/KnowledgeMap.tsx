import { words } from "../../../shared/intelligence";
import {
  Component,
  lazy,
  Suspense,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useWorkspace } from "../local/store";
import type { GraphResponse } from "../contracts";
import { nextReview } from "../../../shared/memory";
import { percent, EmptyState, LoadState } from "./common";
import { ReferenceMap } from "./ReferenceMap";
import { InterfaceIcon } from "../components/InterfaceIcon";
import { shortCourse } from "./presentation";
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
        <p>3D rendering is unavailable on this device.</p>
        <button className="btn" onClick={this.props.onFallback}>
          Use the 2D map
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
export function KnowledgeMap() {
  const { data, error } = useWorkspace(),
    [params] = useSearchParams(),
    [query, setQuery] = useState(params.get("search") ?? ""),
    [course, setCourse] = useState(""),
    [risk, setRisk] = useState(params.get("risk") === "true"),
    [exam, setExam] = useState(""),
    [selected, setSelected] = useState<string | null>(params.get("concept")),
    [filters, setFilters] = useState(false),
    [mode, setMode] = useState<"3d" | "2d" | "list">("2d"),
    [sizeMode, setSizeMode] = useState<"connections" | "uniform">(
      "connections",
    );
  const graph = useMemo<GraphResponse>(() => {
    if (!data)
      return { courses: [], nodes: [], edges: [], crossCourseLinks: [] };
    const selection = data.exams.find((e) => e.id === exam);
    const nodes = data.concepts
      .filter(
        (c) =>
          (!course || c.courseId === course) &&
          (!risk || c.retention < data.preferences.target) &&
          (!selection || selection.courseIds.includes(c.courseId)) &&
          (!query || words(query).some((w) => words(c.label).includes(w))),
      )
      .map((c) => ({
        ...c,
        connectionCount: sizeMode === "uniform" ? 0 : c.connectionCount,
        unassessed: !data.reviews.some((r) => r.conceptId === c.id),
      }));
    const ids = new Set(nodes.map((n) => n.id));
    return {
      courses: data.courses.filter((c) =>
        nodes.some((n) => n.courseId === c.id),
      ),
      nodes,
      edges: data.edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
      crossCourseLinks: [],
    };
  }, [data, course, query, risk, exam, sizeMode]);
  if (!data) return <LoadState error={error} />;
  if (!data.concepts.length)
    return (
      <EmptyState
        title="A map starts with one idea."
        description="Bring your notes and confirm the concepts you want to remember."
        to="/app/upload"
        action="Add your first notes"
      />
    );
  const current = data.concepts.find(
      (c) => c.id === (selected ?? graph.nodes[0]?.id),
    ),
    source = data.sources.find((s) => s.id === current?.sourceId);
  const hits = current
    ? data.questions.filter((q) => q.confirmed && q.conceptId === current.id)
        .length
    : 0;
  const due = current
    ? new Date(
        nextReview(
          current.lastReviewed,
          current.stability,
          current.initial,
          data.preferences.target,
        ),
      )
    : null;
  return (
    <div className="feature-page map-page">
      <header className="section-heading">
        <h1>Knowledge Map</h1>
        <div className="map-toolbar">
          <label className="map-search">
            <span className="sr-only">Find a concept</span>
            <InterfaceIcon name="search" size={14} />
            <input
              type="search"
              placeholder="Find a concept"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <button
            className="btn"
            aria-expanded={filters}
            onClick={() => setFilters((v) => !v)}
          >
            Filters
          </button>
          <div className="segmented" aria-label="Map display">
            <button
              className={mode !== "list" ? "selected" : ""}
              aria-pressed={mode !== "list"}
              onClick={() => setMode("2d")}
            >
              Map
            </button>
            <button
              className={mode === "list" ? "selected" : ""}
              aria-pressed={mode === "list"}
              onClick={() => setMode("list")}
            >
              List
            </button>
          </div>
        </div>
      </header>
      {filters && (
        <section
          className="filter-bar map-filter-panel"
          aria-label="Map filters"
        >
          <label className="field">
            Course
            <select
              aria-label="Course"
              value={course}
              onChange={(e) => setCourse(e.target.value)}
            >
              <option value="">All courses</option>
              {data.courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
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
      {!graph.nodes.length ? (
        <p className="empty-copy">
          No concepts match these filters. Change your search or clear the
          filters.
        </p>
      ) : (
        <div className="knowledge-layout">
          <div>
            <div className="map-surface">
              {mode === "3d" ? (
                <GraphBoundary onFallback={() => setMode("2d")}>
                  <Suspense fallback={<LoadState />}>
                    <Map3D
                      graph={graph}
                      onSelect={setSelected}
                      sizeMode={sizeMode}
                    />
                  </Suspense>
                </GraphBoundary>
              ) : mode === "2d" ? (
                <ReferenceMap
                  graph={graph}
                  selected={current?.id ?? null}
                  onSelect={setSelected}
                />
              ) : (
                <div className="concept-list">
                  {graph.nodes.map((c) => (
                    <button
                      className="concept-row"
                      key={c.id}
                      onClick={() => setSelected(c.id)}
                    >
                      <span>
                        <strong>{c.label}</strong>
                        <small>
                          {shortCourse(
                            data.courses.find((x) => x.id === c.courseId)
                              ?.name ?? "",
                          )}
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
              )}
            </div>
            <p className="graph-caption">
              Select a concept to see its links · colour = estimated retention ·
              ring = assessed understanding
            </p>
          </div>
          {current && (
            <aside
              className="concept-detail"
              aria-label={`${current.label} details`}
            >
              <p className="concept-course">
                {shortCourse(
                  data.courses.find((c) => c.id === current.courseId)?.name ??
                    "",
                )}
              </p>
              <h2>{current.label}</h2>
              <p>{current.description}</p>
              <dl className="detail-stats">
                <div>
                  <dt>
                    retention ·{" "}
                    {current.retention < data.preferences.target
                      ? "at risk"
                      : "estimated"}
                  </dt>
                  <dd
                    className={current.retention < 0.5 ? "memory-at-risk" : ""}
                  >
                    {percent(current.retention)}
                  </dd>
                </div>
                <div>
                  <dt>understanding</dt>
                  <dd>
                    {current.confidence === null
                      ? "—"
                      : percent(current.confidence)}
                  </dd>
                </div>
              </dl>
              <p className="detail-summary">
                {due && due.getTime() <= Date.now()
                  ? "Review today"
                  : due
                    ? `Review ${due.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`
                    : "Not assessed"}
                {hits
                  ? ` · asked in ${hits} past paper${hits === 1 ? "" : "s"}`
                  : ""}
                <br />
                From{" "}
                <Link
                  className="detail-source-link"
                  to={"/app/library?concept=" + current.id}
                >
                  {source?.name ?? "Your notes"}
                  {current.page ? `, p. ${current.page}` : ""}
                </Link>
              </p>
              <div className="btn-row">
                <Link
                  className="btn btn-primary"
                  to={"/app/review?concept=" + current.id}
                >
                  Start recall
                </Link>
                <Link
                  className="btn"
                  to={
                    "/app/review?concept=" + current.id + "&method=teach-back"
                  }
                >
                  Teach back
                </Link>
              </div>
              <details className="concept-extra">
                <summary>Source, review history & connections</summary>
                <p className="help-text">
                  {
                    data.reviews.filter((r) => r.conceptId === current.id)
                      .length
                  }{" "}
                  review events. Limited history means limited prediction
                  confidence.
                </p>
                <blockquote>{current.excerpt}</blockquote>
                {data.edges
                  .filter(
                    (e) => e.source === current.id || e.target === current.id,
                  )
                  .map((e) => {
                    const other = data.concepts.find(
                      (c) =>
                        c.id ===
                        (e.source === current.id ? e.target : e.source),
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
                            setRisk(false);
                          }}
                        >
                          {other.label} · {e.relationType}
                        </button>
                      )
                    );
                  })}
                <p className="help-text">
                  Gray nodes have no recall evidence. Size shows{" "}
                  {sizeMode === "connections"
                    ? "connectivity"
                    : "uniform importance"}
                  . Estimates are not measured memory.
                </p>
              </details>
            </aside>
          )}
        </div>
      )}
      <details className="map-accessible">
        <summary>Accessible concept selector</summary>
        <p className="help-text">
          Choose a concept with the keyboard or screen reader. The detail panel
          contains the same information as the map.
        </p>
        <div className="capture-links">
          {graph.nodes.map((c) => (
            <button
              key={c.id}
              className="btn btn-small"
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
