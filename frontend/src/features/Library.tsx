import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  deleteConcept,
  deleteSource,
  mutate,
  useWorkspace,
} from "../local/store";
import { EmptyState, LoadState, percent } from "./common";
import { appPath } from "../lib/urls";
export function Library() {
  const { data, error } = useWorkspace(),
    [params] = useSearchParams(),
    [search, setSearch] = useState(""),
    [selected, setSelected] = useState(params.get("concept") ?? ""),
    [title, setTitle] = useState(""),
    [description, setDescription] = useState(""),
    [message, setMessage] = useState(""),
    [deleting, setDeleting] = useState(false),
    [deletingSource, setDeletingSource] = useState(false);
  const current = data?.concepts.find((c) => c.id === selected);
  useEffect(() => {
    setTitle(current?.label ?? "");
    setDescription(current?.description ?? "");
    setDeleting(false);
    setDeletingSource(false);
    setMessage("");
  }, [selected, current?.label, current?.description]);
  if (!data) return <LoadState error={error} />;
  if (!data.concepts.length && !data.captures.length)
    return (
      <EmptyState
        title="Your library begins here."
        description="Keep your sources, confirmed concepts, and captured thoughts together."
        to="/app/upload"
        action="Import notes"
      />
    );
  const source = data.sources.find((s) => s.id === current?.sourceId);
  return (
    <div className="feature-page library-page">
      <div className="section-heading">
        <div>
          <p className="recall-section-index">YOUR MATERIAL</p>
          <h1>Library</h1>
          <p className="lede">
            {data.courses.length} courses · {data.sources.length} sources ·{" "}
            {data.concepts.length} confirmed concepts
          </p>
        </div>
        <Link className="btn btn-primary" to="/app/upload">
          Add notes
        </Link>
      </div>
      {data.captures.length > 0 && (
        <section className="panel inbox">
          <h2>Capture inbox</h2>
          {data.captures.map((c) => (
            <article key={c.id}>
              <p>{c.text}</p>
              <div className="btn-row">
                <button
                  className="btn btn-small"
                  onClick={() =>
                    void mutate((w) => {
                      w.draft = c.text;
                    })
                      .then(() => location.assign(appPath("app/notes")))
                      .catch((e) => setMessage(e.message))
                  }
                >
                  Open for confirmation
                </button>
                <button
                  className="btn btn-small btn-quiet"
                  onClick={() =>
                    void mutate((w) => {
                      w.captures = w.captures.filter((x) => x.id !== c.id);
                    }).catch((e) => setMessage(e.message))
                  }
                >
                  Remove inbox copy
                </button>
              </div>
            </article>
          ))}
        </section>
      )}
      <div className="library-layout">
        <section>
          <label className="field library-search">
            Search concepts
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="A title or an idea…"
            />
          </label>
          {data.courses.map((course) => {
            const concepts = data.concepts.filter(
              (c) =>
                c.courseId === course.id &&
                (c.label + " " + c.description)
                  .toLowerCase()
                  .includes(search.toLowerCase()),
            );
            return (
              <section key={course.id} className="library-course">
                <h2>
                  {course.name}
                  <small>{concepts.length} concepts</small>
                </h2>
                {concepts.map((c) => (
                  <button
                    className={
                      "concept-row" + (selected === c.id ? " is-selected" : "")
                    }
                    key={c.id}
                    onClick={() => setSelected(c.id)}
                  >
                    <span>
                      <strong>{c.label}</strong>
                      <small>
                        {c.confidence === null
                          ? "Understanding not assessed"
                          : percent(c.confidence) + " latest assessment"}
                      </small>
                    </span>
                    <span>{percent(c.retention)} estimated</span>
                  </button>
                ))}
              </section>
            );
          })}
        </section>
        <aside className="panel library-editor">
          {current ? (
            <>
              <p className="recall-section-index">EDIT CONFIRMED KNOWLEDGE</p>
              <label className="field">
                Concept title
                <input
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <label className="field">
                Description / key ideas
                <textarea
                  aria-label="Description / key ideas"
                  rows={8}
                  value={description}
                  maxLength={6000}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
              <div className="btn-row">
                <button
                  className="btn btn-primary"
                  disabled={!title.trim() || !description.trim()}
                  onClick={() =>
                    void mutate((w) => {
                      const c = w.concepts.find((c) => c.id === selected);
                      if (!c) throw new Error("Concept not found.");
                      if (
                        w.concepts.some(
                          (c) =>
                            c.id !== selected &&
                            c.courseId === current.courseId &&
                            c.label.toLowerCase() ===
                              title.trim().toLowerCase(),
                        )
                      )
                        throw new Error(
                          "That title already exists in this course.",
                        );
                      c.label = title.trim();
                      c.description = description.trim();
                      c.keyIdeas = description
                        .split(/(?<=[.!?])\s+/)
                        .filter(Boolean)
                        .slice(0, 8);
                    })
                      .then(() =>
                        setMessage(
                          "Saved. The original source and review history are preserved.",
                        ),
                      )
                      .catch((e) => setMessage(e.message))
                  }
                >
                  Save concept
                </button>
                <Link className="btn" to={"/app/review?concept=" + selected}>
                  Review
                </Link>
              </div>
              <details>
                <summary>
                  Original notes · {source?.name}
                  {current.page ? ` · page ${current.page}` : ""}
                </summary>
                <pre className="source-text">
                  {source?.text ?? current.excerpt}
                </pre>
                {source &&
                  (deletingSource ? (
                    <div className="danger-confirm">
                      <p>
                        Delete this source and all{" "}
                        {
                          data.concepts.filter((c) => c.sourceId === source.id)
                            .length
                        }{" "}
                        concepts extracted from it, including their review
                        history?
                      </p>
                      <div className="btn-row">
                        <button
                          className="btn btn-danger"
                          onClick={() =>
                            void deleteSource(source.id)
                              .then(() => setSelected(""))
                              .catch((e) => setMessage(e.message))
                          }
                        >
                          Confirm source deletion
                        </button>
                        <button
                          className="btn"
                          onClick={() => setDeletingSource(false)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      className="text-button danger-text"
                      onClick={() => setDeletingSource(true)}
                    >
                      Delete original source and its concepts
                    </button>
                  ))}
              </details>
              <p className="help-text">
                Created {new Date(current.createdAt).toLocaleDateString()}.
                Editing a description does not count as recall or improve an
                assessment score.
              </p>
              {deleting ? (
                <div className="danger-confirm">
                  <p>
                    Delete this concept and its review history? This cannot be
                    undone.
                  </p>
                  <div className="btn-row">
                    <button
                      className="btn btn-danger"
                      onClick={() =>
                        void deleteConcept(selected)
                          .then(() => setSelected(""))
                          .catch((e) => setMessage(e.message))
                      }
                    >
                      Confirm deletion
                    </button>
                    <button className="btn" onClick={() => setDeleting(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  className="text-button danger-text"
                  onClick={() => setDeleting(true)}
                >
                  Delete concept and review history
                </button>
              )}
            </>
          ) : (
            <div className="empty-state">
              <h2>Choose an idea.</h2>
              <p>
                Read its original source, refine the description, or start a
                recall session.
              </p>
            </div>
          )}
          {message && (
            <p className="note note-info" role="status">
              {message}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
