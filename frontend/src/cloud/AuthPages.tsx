import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { AuthShell } from "../components/AuthShell";
import { useSession } from "../state/session";
import { auth } from "../auth";
import { supabase } from "./client";

export function SupabaseAuthPage({ mode }: { mode: "login" | "signup" }) {
  const { session, loading, signIn, signUp } = useSession();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  if (!loading && session) return <Navigate to="/app/home" replace />;
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (mode === "login") {
        await signIn(email, password);
        navigate("/app/home", { replace: true });
      } else {
        const result = await signUp(email, password);
        if (result === "confirm") {
          setPassword("");
          setMessage(
            "Check your email and open the confirmation link to finish signing up. You can then log in here.",
          );
        } else navigate("/app/home", { replace: true });
      }
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Sign-in failed. Please retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <AuthShell>
      <form className="auth-card" onSubmit={submit}>
        <h1>{mode === "login" ? "Welcome back." : "Create your account."}</h1>
        <p className="auth-intro">
          Your notes and reviews are saved to your private Supabase workspace.
        </p>
        <label className="field">
          Email
          <input
            required
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="field">
          Password
          <input
            required
            minLength={mode === "signup" ? 8 : undefined}
            type="password"
            autoComplete={
              mode === "login" ? "current-password" : "new-password"
            }
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {message && (
          <p role="status" className="note note-info">
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className="note note-error">
            {error}
          </p>
        )}
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? "One moment…" : mode === "login" ? "Log in" : "Sign up"}
        </button>
        <p className="auth-switch">
          <Link to={mode === "login" ? "/signup" : "/login"}>
            {mode === "login" ? "Create an account" : "Log in"}
          </Link>
          {" · "}
          <Link to="/forgot">Reset password</Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function SupabaseForgotPage() {
  const { session, loading } = useSession();
  const navigate = useNavigate();
  const recovering =
    new URLSearchParams(window.location.search).get("recovery") === "1";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    if (hash.get("error_description")) setError(hash.get("error_description")!);
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (recovering) {
        if (!session)
          throw new Error(
            "Open a valid password reset link from your email first.",
          );
        const { error } = await supabase().auth.updateUser({ password });
        if (error) throw error;
        navigate("/app/home", { replace: true });
      } else {
        await auth.forgotPassword(email.trim());
        setMessage(
          "If an account exists for that email, a password reset link is on its way.",
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please retry.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <AuthShell>
      <form className="auth-card" onSubmit={submit}>
        <h1>Reset your password</h1>
        {recovering ? (
          <label className="field">
            New password
            <input
              required
              minLength={8}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        ) : (
          <label className="field">
            Email
            <input
              required
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
        )}
        {message && (
          <p role="status" className="note note-info">
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className="note note-error">
            {error}
          </p>
        )}
        <button
          className="btn btn-primary btn-block"
          disabled={busy || loading || (recovering && !session)}
        >
          {busy
            ? "One moment…"
            : recovering
              ? "Save password"
              : "Send reset link"}
        </button>
        <p className="auth-switch">
          <Link to="/login">Back to log in</Link>
        </p>
      </form>
    </AuthShell>
  );
}
