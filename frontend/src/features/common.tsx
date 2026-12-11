import { Link } from "react-router-dom";
export const percent = (n: number) => `${Math.round(n * 100)}%`;
export function LoadState({ error }: { error?: string }) {
  return (
    <div className="page-center" role={error ? "alert" : "status"}>
      {error ? (
        <p className="note note-error">{error}</p>
      ) : (
        <>
          <span className="spinner" /> Loading your workspace…
        </>
      )}
    </div>
  );
}
export function EmptyState({
  title,
  description,
  to,
  action,
}: {
  title: string;
  description: string;
  to: string;
  action: string;
}) {
  return (
    <div className="feature-page empty-state">
      <p className="recall-section-index">A PLACE TO BEGIN</p>
      <h1>{title}</h1>
      <p>{description}</p>
      <Link className="btn btn-primary" to={to}>
        {action}
      </Link>
    </div>
  );
}
