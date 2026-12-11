import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Brand } from "../components/Brand";
import { DemoButton } from "../components/DemoButton";
import { ThemeToggle } from "../components/ThemeToggle";
import { useSession } from "../state/session";
export function DeviceEntry() {
  const { session, loading, signIn } = useSession(),
    navigate = useNavigate(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  if (session && !loading) return <Navigate to="/app/home" replace />;
  return (
    <div className="auth-page">
      <header className="topnav topnav-plain">
        <Brand to="/" />
        <ThemeToggle />
      </header>
      <section className="auth-card">
        <p className="recall-section-index">KEEP WHAT YOU LEARN</p>
        <h1>Your space to remember.</h1>
        <p className="auth-intro">
          Start privately on this device. No account, password or API key
          required.
        </p>
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void signIn("personal@recall.local", "device-workspace")
              .then(() => navigate("/app/home"))
              .catch((e) => {
                setError(e.message);
                setBusy(false);
              });
          }}
        >
          {busy ? "Opening…" : "Continue on this device"}
        </button>
        <p className="auth-switch">
          Or explore with clearly labeled sample data.
        </p>
        <DemoButton className="btn btn-block" />
        <p className="help-text">
          Your personal and sample workspaces are stored separately. Device mode
          is private local storage, not a secure cloud account. Anyone with this
          browser profile can access its saved material.
        </p>
        {error && (
          <p role="alert" className="note note-error">
            {error}
          </p>
        )}
      </section>
    </div>
  );
}
