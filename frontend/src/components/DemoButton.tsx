import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { USE_FIXTURES, USE_LOCAL } from "../config";
import { useSession } from "../state/session";

export function DemoButton({ className = "btn btn-primary" }: { className?: string }) {
  const { signIn } = useSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  if (!USE_FIXTURES && !USE_LOCAL) return null;

  const start = async () => {
    setBusy(true);
    setError(false);
    try {
      await signIn("demo@recall.local", "demo-only");
      navigate("/app/home");
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={start}>
        {busy ? "Opening demo…" : USE_LOCAL ? "Explore interactive demo" : "Try demo"}
      </button>
      {error && <p role="alert">Could not open the demo. Try again.</p>}
    </>
  );
}
