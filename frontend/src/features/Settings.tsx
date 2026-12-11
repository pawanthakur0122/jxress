import { ThemeToggle } from "../components/ThemeToggle";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  deleteWorkspace,
  mutate,
  resetDemo,
  useWorkspace,
} from "../local/store";
import { useSession } from "../state/session";
import { LoadState } from "./common";
import type { Preferences } from "../local/types";
import { USE_SUPABASE } from "../config";
export function Settings() {
  const { data, error } = useWorkspace(),
    { signOut } = useSession(),
    navigate = useNavigate(),
    [message, setMessage] = useState(""),
    [confirm, setConfirm] = useState(""),
    [resetting, setResetting] = useState(false),
    [aiConsent, setAiConsent] = useState(false);
  if (!data) return <LoadState error={error} />;
  const update = (patch: Partial<Preferences>) =>
    void mutate((w) => {
      Object.assign(w.preferences, patch);
    })
      .then(() =>
        setMessage(
          USE_SUPABASE
            ? "Preferences saved to your account."
            : "Preferences saved on this device.",
        ),
      )
      .catch((e) => setMessage(e.message));
  const notify = async () => {
    if (!("Notification" in window)) {
      setMessage(
        "Browser notifications are not supported here. In-app review recommendations remain available.",
      );
      return;
    }
    const permission = await Notification.requestPermission();
    update({ notifications: permission === "granted" });
    setMessage(
      permission === "granted"
        ? "Browser reminders enabled while this app is open."
        : "Notification permission was not granted. In-app reminders still work.",
    );
  };
  return (
    <div className="feature-page settings-feature">
      <div className="section-heading">
        <div>
          <p className="recall-section-index">YOUR PREFERENCES</p>
          <h1>Settings</h1>
          <p className="lede">
            {USE_SUPABASE
              ? "A private workspace saved to your Supabase account."
              : "A private workspace stored in this browser. No cloud account is being created."}
          </p>
        </div>
      </div>
      <div className="two-fields">
        <section className="panel form-stack">
          <h2>Learning preferences</h2>
          <div className="appearance-options">
            <span>Appearance</span>
            <ThemeToggle />
            <button
              className="btn btn-small"
              onClick={() =>
                window.dispatchEvent(new Event("recall-toggle-sidebar"))
              }
            >
              Toggle sidebar
            </button>
          </div>
          <button
            className="text-button"
            onClick={() =>
              void mutate((w) => {
                w.deferrals = {};
              })
                .then(() =>
                  setMessage("Postponed concepts are available again."),
                )
                .catch((e) => setMessage(e.message))
            }
          >
            Restore postponed concepts to the queue
          </button>
          <label className="field">
            Primary goal
            <select
              aria-label="Primary goal"
              value={data.preferences.goal}
              onChange={(e) => update({ goal: e.target.value })}
            >
              {[
                "College examinations",
                "Technical learning",
                "Interview preparation",
                "General knowledge retention",
              ].map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Review target
            <select
              aria-label="Review target"
              value={data.preferences.target}
              onChange={(e) => update({ target: Number(e.target.value) })}
            >
              {[0.5, 0.6, 0.7, 0.8, 0.9].map((t) => (
                <option key={t} value={t}>
                  {Math.round(t * 100)}% estimated retention
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Daily study time
            <input
              type="number"
              min={3}
              max={240}
              value={data.preferences.dailyMinutes}
              onChange={(e) =>
                update({
                  dailyMinutes: Math.min(
                    240,
                    Math.max(3, Number(e.target.value) || 3),
                  ),
                })
              }
            />
          </label>
          <label className="field">
            Text size
            <select
              aria-label="Text size"
              value={data.preferences.fontScale}
              onChange={(e) => update({ fontScale: Number(e.target.value) })}
            >
              <option value={1}>Standard</option>
              <option value={1.1}>Larger</option>
              <option value={1.2}>Largest</option>
            </select>
          </label>
          <p className="help-text">
            The memory curve uses a documented 2-day initial stability
            assumption. New concepts remain unassessed until you commit
            evidence. Predictions are uncertain.
          </p>
        </section>
        <section className="panel form-stack">
          <h2>Voice and accessibility</h2>
          <label className="field">
            Speech language / accent
            <select
              aria-label="Speech language / accent"
              value={data.preferences.language}
              onChange={(e) => update({ language: e.target.value })}
            >
              {[
                ["en-US", "English (US)"],
                ["en-IN", "English (India)"],
                ["en-GB", "English (UK)"],
                ["en-AU", "English (Australia)"],
                ["hi-IN", "हिन्दी (Hindi)"],
                ["kn-IN", "ಕನ್ನಡ (Kannada)"],
                ["te-IN", "తెలుగు (Telugu)"],
                ["ne-NP", "नेपाली (Nepali)"],
              ].map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Question playback speed
            <select
              aria-label="Question playback speed"
              value={data.preferences.playbackRate}
              onChange={(e) => update({ playbackRate: Number(e.target.value) })}
            >
              {[0.75, 1, 1.25, 1.5].map((r) => (
                <option value={r} key={r}>
                  {r}×
                </option>
              ))}
            </select>
          </label>
          <p className="help-text">
            Text alternatives work everywhere. Browser speech recognition
            depends on browser, permission and connectivity and may use external
            processing. Edit transcripts before assessing. Accent, grammar and
            speech speed are not graded. Raw audio is not retained.
          </p>
          <h3>Enhanced evaluation (optional)</h3>
          <label className="check-line">
            <input
              type="checkbox"
              checked={aiConsent || data.preferences.provider === "enhanced"}
              onChange={(e) => {
                setAiConsent(e.target.checked);
                if (!e.target.checked) update({ provider: "deterministic" });
              }}
            />
            I consent to sending the selected concept source and my answer to
            the server-configured Gemini or local model provider. Free Gemini
            processing can be used to improve Google’s products.
          </label>
          <label className="field">
            Assessment provider
            <select
              aria-label="Assessment provider"
              value={data.preferences.provider}
              onChange={(e) =>
                update({ provider: e.target.value as Preferences["provider"] })
              }
            >
              <option value="deterministic">
                Local approximate phrase assessment
              </option>
              <option
                value="enhanced"
                disabled={
                  !aiConsent && data.preferences.provider !== "enhanced"
                }
              >
                Optional configured server provider
              </option>
            </select>
          </label>
          <p className="help-text">
            No credentials go in the browser. The server must be configured
            separately; missing configuration, quota failures or invalid
            responses use the local fallback.
          </p>
        </section>
      </div>
      <section className="panel form-stack">
        <h2>Memory Rescue reminders</h2>
        <p className="help-text">
          In-app reminders use your review target. Optional browser reminders
          are checked while ReCall is open. Background Web Push and WhatsApp are
          not configured.
        </p>
        <div className="btn-row">
          <button className="btn" onClick={() => void notify()}>
            Enable browser reminders
          </button>
          <button
            className="btn"
            onClick={() => update({ notifications: false })}
          >
            Disable browser reminders
          </button>
        </div>
        <div className="two-fields">
          <label className="field">
            Quiet hours start (local hour)
            <input
              type="number"
              min={0}
              max={23}
              value={data.preferences.quietStart}
              onChange={(e) =>
                update({
                  quietStart: Math.max(0, Math.min(23, Number(e.target.value))),
                })
              }
            />
          </label>
          <label className="field">
            Quiet hours end (local hour)
            <input
              type="number"
              min={0}
              max={23}
              value={data.preferences.quietEnd}
              onChange={(e) =>
                update({
                  quietEnd: Math.max(0, Math.min(23, Number(e.target.value))),
                })
              }
            />
          </label>
        </div>
        <p className="help-text">
          At most one browser digest per local day per workspace. Snooze from
          Home to pause it for a day. Equal quiet hours mean no quiet period.
        </p>
      </section>
      <section className="panel form-stack">
        <h2>Your data and offline access</h2>
        <p>
          {USE_SUPABASE ? (
            "Sources, concepts, assessment answers and review events are saved in Supabase and restricted to your account."
          ) : (
            <>
              Sources, concepts, assessment answers and review events are stored
              in IndexedDB on this device. They are not encrypted against
              someone using the same browser profile. Local workspaces are not
              multi-user authentication.
            </>
          )}
        </p>
        <p className="help-text">
          {USE_SUPABASE ? (
            "An internet connection is required to load and save. Changes are confirmed only after the database accepts them. Other devices refresh on navigation or within one minute."
          ) : (
            <>
              Installed production builds can reopen offline after the
              application shell has cached. Local notes and reviews do not need
              a network. OCR downloads and browser voice may need connectivity.
              No cloud synchronization is claimed.
            </>
          )}
        </p>
        <button
          className="btn"
          onClick={() => {
            const url = URL.createObjectURL(
              new Blob([JSON.stringify(data, null, 2)], {
                type: "application/json",
              }),
            );
            const a = document.createElement("a");
            a.href = url;
            a.download = `recall-${data.demo ? "sample" : "personal"}-backup.json`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            setMessage(
              "Export downloaded. It contains your private source material and review answers.",
            );
          }}
        >
          Export workspace backup
        </button>
        <details>
          <summary>Install ReCall</summary>
          <p className="help-text">
            In a production build served over HTTPS or localhost, use your
            browser’s Install app action. On iPhone, use Safari → Share → Add to
            Home Screen.{" "}
            {USE_SUPABASE
              ? "Supabase workspaces need an internet connection."
              : "Visit your workspace online once before using it offline."}
          </p>
        </details>
        {data.demo && (
          <div>
            {resetting ? (
              <div className="btn-row">
                <button
                  className="btn"
                  onClick={() =>
                    void resetDemo()
                      .then(() => {
                        setResetting(false);
                        setMessage(
                          "Sample workspace restored. Personal data is unchanged.",
                        );
                      })
                      .catch((e) => setMessage(e.message))
                  }
                >
                  Confirm reset sample data
                </button>
                <button className="btn" onClick={() => setResetting(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button className="btn" onClick={() => setResetting(true)}>
                Reset sample workspace
              </button>
            )}
          </div>
        )}
        <div className="danger-zone">
          <h3>Delete this workspace</h3>
          <p>
            Removes notes, sources, concepts, examinations, captures and review
            history for this workspace. This cannot be undone. Export a backup
            first if you need it.
          </p>
          <label className="field">
            Type DELETE to confirm
            <input
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </label>
          <button
            className="btn btn-danger"
            disabled={confirm !== "DELETE"}
            onClick={() =>
              void deleteWorkspace()
                .then(() => {
                  navigate("/", { replace: true, flushSync: true });
                  signOut();
                })
                .catch((e) => setMessage(e.message))
            }
          >
            Delete workspace and its data
          </button>
        </div>
      </section>
      {message && (
        <p role="status" className="note note-info">
          {message}
        </p>
      )}
    </div>
  );
}
