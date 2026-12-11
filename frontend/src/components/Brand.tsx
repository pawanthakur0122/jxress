import { Link } from "react-router-dom";
export function Brand({ to }: { to: string }) {
  return (
    <Link to={to} className="brand" aria-label="ReCall">
      <span className="brand-dot" aria-hidden="true" />
      <span>ReCall</span>
    </Link>
  );
}
