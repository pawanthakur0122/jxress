import { Link } from "react-router-dom";
import { useState } from "react";
import { mutate } from "../local/store";
import { InterfaceIcon } from "../components/InterfaceIcon";
import type { PaperMatch } from "../../../shared/intelligence";
import type { Workspace } from "../local/types";

/** Voice Studio link that practises these concepts with their exam-paper questions. */
function practiseLink(conceptIds: string[], questionId?: string) {
  return (
    `/app/voice?category=exam&concepts=${conceptIds.map(encodeURIComponent).join(",")}` +
    (questionId ? `&question=${encodeURIComponent(questionId)}` : "")
  );
}

/**
 * Every question saved from the learner's exam papers, grouped by paper.
 * Voice Studio's Exam preparation asks these exact questions first.
 */
export function SavedQuestions({
  data,
  questions,
}: {
  data: Workspace;
  questions: PaperMatch[];
}) {
  const [deleting, setDeleting] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  async function removePaper(paper: string) {
    setDeleting(paper);
    setMessage("");
    try {
      await mutate((workspace) => {
        workspace.questions = workspace.questions.filter(
          (q) => q.source !== paper,
        );
      });
      setMessage(`“${paper}” and all its questions were deleted.`);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not delete this paper. Try again.",
      );
    } finally {
      setDeleting(null);
    }
  }
  // Newest paper first; it starts open.
  const papers = [...new Set(questions.map((q) => q.source).reverse())];
  const concept = (id: string | null) =>
    id ? data.concepts.find((c) => c.id === id) : undefined;
  return (
    <section
      className="saved-questions"
      aria-labelledby="saved-questions-title"
    >
      <header className="saved-questions-head">
        <div>
          <h2 id="saved-questions-title">Saved exam questions</h2>
          <p>
            {questions.length
              ? `${questions.length} ${questions.length === 1 ? "question" : "questions"} from ${papers.length} ${papers.length === 1 ? "paper" : "papers"}. Voice Studio asks these exact questions first when you choose Exam preparation.`
              : "Questions from the papers you check are saved here, so Voice Studio can ask you the exact questions."}
          </p>
        </div>
      </header>
      {message && <p role="status">{message}</p>}
      {papers.map((paper, index) => {
        const items = questions.filter((q) => q.source === paper),
          years = [...new Set(items.map((q) => q.year))].sort(),
          linked = items.filter((q) => concept(q.conceptId));
        // Practise the paper's subject with the most linked questions (Voice Studio takes one subject, up to five topics).
        const byCourse = new Map<string, Map<string, number>>();
        for (const q of linked) {
          const c = concept(q.conceptId)!;
          const topics = byCourse.get(c.courseId) ?? new Map<string, number>();
          topics.set(c.id, (topics.get(c.id) ?? 0) + 1);
          byCourse.set(c.courseId, topics);
        }
        const best = [...byCourse.values()].sort(
          (a, b) =>
            [...b.values()].reduce((s, n) => s + n, 0) -
            [...a.values()].reduce((s, n) => s + n, 0),
        )[0];
        const topics = best
          ? [...best]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 5)
              .map(([id]) => id)
          : [];
        return (
          <details className="saved-paper" key={paper} open={index === 0}>
            <summary>
              <span className="saved-paper-name">{paper}</span>
              <span className="saved-paper-meta">
                {years.join(", ")} · {items.length}{" "}
                {items.length === 1 ? "question" : "questions"}
              </span>
            </summary>
            <div className="saved-paper-controls">
              <button
                type="button"
                className="btn btn-small saved-paper-delete"
                aria-label={`Delete paper: ${paper}`}
                disabled={deleting !== null}
                onClick={() => void removePaper(paper)}
              >
                <InterfaceIcon name="trash" size={15} />
                {deleting === paper ? "Deleting…" : "Delete paper"}
              </button>
            </div>
            <ol className="saved-question-list">
              {items.map((q) => {
                const c = concept(q.conceptId);
                return (
                  <li className="saved-question" key={q.id}>
                    <div>
                      <p>{q.text}</p>
                      <small>
                        {q.marks ? `${q.marks} marks · ` : ""}
                        {c
                          ? `${c.label} · ${data.courses.find((k) => k.id === c.courseId)?.name ?? ""}`
                          : "Not linked to a concept yet"}
                      </small>
                    </div>
                    {c && (
                      <Link
                        className="btn btn-small"
                        to={practiseLink([c.id], q.id)}
                        aria-label={`Practise aloud: ${q.text}`}
                      >
                        Practise aloud
                      </Link>
                    )}
                  </li>
                );
              })}
            </ol>
            <div className="saved-paper-foot">
              {topics.length > 0 && (
                <Link
                  className="btn btn-primary btn-small"
                  to={practiseLink(topics)}
                >
                  Practise this paper in Voice Studio
                </Link>
              )}
              {linked.length < items.length && (
                <small>
                  {items.length - linked.length} not linked to a concept, so
                  Voice Studio cannot ask{" "}
                  {items.length - linked.length === 1 ? "it" : "them"} yet.
                </small>
              )}
            </div>
          </details>
        );
      })}
    </section>
  );
}
