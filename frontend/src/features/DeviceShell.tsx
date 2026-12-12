import { NotificationBell } from "./Notifications";
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { Brand } from "../components/Brand";
import { ThemeToggle } from "../components/ThemeToggle";
import { ProjectCredit } from "../components/ProjectCredit";
import { InterfaceIcon, type IconName } from "../components/InterfaceIcon";
import { useSession } from "../state/session";
import { useWorkspace } from "../local/store";
import { USE_SUPABASE } from "../config";
import { intent, words } from "../../../shared/intelligence";
import { useSpeech } from "../voice/speech";
const Capture = lazy(() =>
  import("./Capture").then((m) => ({ default: m.Capture })),
);
const KnowledgeMap = lazy(() =>
  import("./KnowledgeMap").then((m) => ({ default: m.KnowledgeMap })),
);
const DESTINATIONS: [string, string, IconName][] = [
  ["home", "Home", "home"],
  ["upload", "Upload Course", "upload"],
  ["map", "Knowledge Map", "map"],
  ["exams", "Exam Prep", "exams"],
  ["review", "Review", "review"],
  ["ask", "Ask AI", "ask"],
  ["voice", "Revi", "mic"],
  ["library", "Library", "library"],
  ["progress", "Progress", "progress"],
  ["settings", "Settings", "settings"],
];
function Dialog({
  children,
  onClose,
  label,
  wide = false,
}: {
  children: ReactNode;
  onClose: () => void;
  label: string;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    return () => ref.current?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`product-dialog ${wide ? "dialog-wide" : "command-dialog"}`}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="dialog-inner">
        {wide && (
          <button
            className="icon-btn dialog-close"
            onClick={onClose}
            aria-label="Close capture"
          >
            <InterfaceIcon name="close" />
          </button>
        )}
        {children}
      </div>
    </dialog>
  );
}
export function DeviceShell() {
  const { signOut } = useSession(),
    { data } = useWorkspace(),
    location = useLocation(),
    navigate = useNavigate();
  const mapActive = location.pathname === "/app/map";
  const [mapVisited, setMapVisited] = useState(mapActive);
  useEffect(() => {
    if (mapActive) setMapVisited(true);
  }, [mapActive]);
  const [collapsed, setCollapsed] = useState(
      localStorage.getItem("recall.sidebar") === "collapsed",
    ),
    [mobile, setMobile] = useState(false),
    [capture, setCapture] = useState(false),
    [palette, setPalette] = useState(false),
    [command, setCommand] = useState(""),
    [commandError, setCommandError] = useState(""),
    [voiceConsent, setVoiceConsent] = useState(false),
    [voiceOptions, setVoiceOptions] = useState(false),
    [online, setOnline] = useState(navigator.onLine);
  const speech = useSpeech(
    (t) => setCommand((s) => (s + " " + t).trim()),
    data?.preferences.language,
    data?.preferences.playbackRate,
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    const onNetwork = () => setOnline(navigator.onLine);
    const toggleSidebar = () =>
      setCollapsed((v) => {
        localStorage.setItem("recall.sidebar", v ? "expanded" : "collapsed");
        return !v;
      });
    window.addEventListener("keydown", onKey);
    window.addEventListener("online", onNetwork);
    window.addEventListener("offline", onNetwork);
    window.addEventListener("recall-toggle-sidebar", toggleSidebar);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("online", onNetwork);
      window.removeEventListener("offline", onNetwork);
      window.removeEventListener("recall-toggle-sidebar", toggleSidebar);
    };
  }, []);
  useEffect(() => {
    setMobile(false);
  }, [location.pathname]);
  useEffect(() => {
    document.documentElement.style.fontSize = `${16 * (data?.preferences.fontScale ?? 1)}px`;
    return () => {
      document.documentElement.style.fontSize = "";
    };
  }, [data?.preferences.fontScale]);
  useEffect(() => {
    if (
      !data?.preferences.notifications ||
      !("Notification" in window) ||
      Notification.permission !== "granted"
    )
      return;
    const at = new Date(),
      hour = at.getHours(),
      p = data.preferences;
    const quiet =
      p.quietStart === p.quietEnd
        ? false
        : p.quietStart < p.quietEnd
          ? hour >= p.quietStart && hour < p.quietEnd
          : hour >= p.quietStart || hour < p.quietEnd;
    const key = "recall.digest." + data.id + "." + at.toLocaleDateString();
    if (
      quiet ||
      Date.parse(p.snoozedUntil) > Date.now() ||
      localStorage.getItem(key)
    )
      return;
    const count = data.concepts.filter((c) => c.retention < p.target).length;
    if (count) {
      localStorage.setItem(key, "sent");
      const notification = new Notification("ReCall", {
        body: `${count} concepts are estimated below your review target. A short recall session is ready.`,
        tag: "recall-daily-" + data.id,
      });
      notification.onclick = () => {
        window.focus();
        navigate("/app/review?minutes=5");
        notification.close();
      };
    }
  }, [data, navigate]);
  const closePalette = () => {
    speech.stop();
    setPalette(false);
    setCommand("");
    setCommandError("");
    setVoiceOptions(false);
  };
  const run = (text = command) => {
    speech.stop();
    const resolved = intent(text);
    setCommandError("");
    if (!resolved) {
      setCommandError(
        "Try “I have five minutes”, “open exam prep”, or choose a destination below. Commands cannot delete or modify your data.",
      );
      return;
    }
    switch (resolved.type) {
      case "OPEN_PAGE":
        navigate("/app/" + resolved.page);
        break;
      case "START_TIMED_REVIEW":
        navigate("/app/review?minutes=" + resolved.minutes);
        break;
      case "OPEN_AT_RISK_CONCEPTS":
        navigate("/app/map?risk=true");
        break;
      case "OPEN_VOICE_CAPTURE":
        setCapture(true);
        break;
      case "START_VIVA":
        navigate("/app/review?method=voice-recall");
        break;
      case "STOP_SESSION":
        setCapture(false);
        navigate("/app/home");
        break;
      case "FIND_CONCEPT": {
        const found =
          data?.concepts.filter((c) =>
            words(resolved.query).some((w) => words(c.label).includes(w)),
          ) ?? [];
        if (found.length === 1) {
          navigate("/app/review?concept=" + found[0].id);
          break;
        }
        if (found.length > 1) {
          setCommand(resolved.query);
          setCommandError("Several concepts match. Choose one below.");
          return;
        }
        navigate("/app/map?search=" + encodeURIComponent(resolved.query));
        break;
      }
      case "SHOW_RELATIONSHIPS":
        navigate("/app/map?search=" + encodeURIComponent(resolved.query));
        break;
    }
    closePalette();
  };
  const risk =
    data?.concepts.filter(
      (c) => c.retention < (data?.preferences.target ?? 0.7),
    ).length ?? 0;
  const weakest = data?.courses
    .map((c) => ({
      name: c.name,
      average:
        data.concepts
          .filter((n) => n.courseId === c.id)
          .reduce((s, n) => s + n.retention, 0) /
        Math.max(1, data.concepts.filter((n) => n.courseId === c.id).length),
    }))
    .sort((a, b) => a.average - b.average)[0];
  return (
    <div className={`device-shell${collapsed ? " sidebar-collapsed" : ""}`}>
      <a className="skip-to-main" href="#workspace-main">
        Skip to content
      </a>
      <aside
        className={`workspace-sidebar${mobile ? " mobile-open" : ""}`}
        aria-label="Workspace sidebar"
      >
        <div className="sidebar-brand">
          <Brand to="/app/home" />
          <button
            className="icon-btn"
            aria-label="Open command palette"
            title="Search · Ctrl+K"
            onClick={() => setPalette(true)}
          >
            <InterfaceIcon name="search" size={16} />
          </button>
        </div>
        <nav aria-label="Workspace">
          {DESTINATIONS.map(([path, label, icon]) => (
            <NavLink
              key={path}
              to={"/app/" + path}
              title={label}
              className={({ isActive }) =>
                isActive ||
                (path === "library" && location.pathname === "/app/notes")
                  ? "active"
                  : ""
              }
            >
              <InterfaceIcon name={icon} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-theme">
            <ThemeToggle showLabel />
          </div>
          {data?.demo && (
            <Link className="workspace-mode-label" to="/app/settings">
              Sample workspace
            </Link>
          )}
          <div className="sidebar-footer-actions">
            <button
              className="sidebar-capture"
              onClick={() => setCapture(true)}
            >
              <InterfaceIcon name="mic" />
              <span>Capture</span>
            </button>
            <button
              className="icon-btn sidebar-leave"
              aria-label="Leave workspace"
              title="Leave workspace"
              onClick={() => {
                speech.stop();
                navigate("/", { replace: true, flushSync: true });
                signOut();
              }}
            >
              <InterfaceIcon name="exit" size={16} />
            </button>
          </div>
        </div>
      </aside>
      {mobile && (
        <button
          className="sidebar-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        />
      )}
      <div className="workspace-body">
        <header className="workspace-topbar">
          <Brand to="/app/home" />
          {data?.demo && (
            <Link className="mobile-workspace-mode" to="/app/settings">
              Demo
            </Link>
          )}
          <div className="mobile-theme">
            <ThemeToggle />
          </div>
          <div className="topbar-notify">
            <NotificationBell />
          </div>
          <button
            className="icon-btn"
            aria-label="Open command palette"
            onClick={() => setPalette(true)}
          >
            <InterfaceIcon name="search" size={20} />
          </button>
        </header>
        {!online && (
          <p className="workspace-offline" role="status">
            {USE_SUPABASE
              ? "Offline · reconnect to load or save your workspace"
              : "Offline · saved locally"}
          </p>
        )}
        <div className="workspace-notify">
          <NotificationBell />
        </div>
        <main id="workspace-main" className="workspace-main">
          {(mapVisited || mapActive) && (
            <div className="workspace-map-route" hidden={!mapActive}>
              <Suspense fallback={<p role="status">Opening your map…</p>}>
                <KnowledgeMap active={mapActive} />
              </Suspense>
            </div>
          )}
          {!mapActive && <Outlet />}
          <footer className="project-credit-footer">
            <ProjectCredit />
          </footer>
        </main>
      </div>
      <button
        className="mobile-capture"
        aria-label="Open voice capture"
        onClick={() => setCapture(true)}
      >
        <InterfaceIcon name="mic" size={23} />
      </button>
      <nav className="mobile-bottom-nav" aria-label="Mobile">
        {DESTINATIONS.filter((d) =>
          ["home", "map", "exams", "review"].includes(d[0]),
        ).map(([path, label, icon]) => (
          <NavLink key={path} to={"/app/" + path}>
            <InterfaceIcon name={icon} size={20} />
            <span>
              {path === "map" ? "Map" : path === "exams" ? "Exams" : label}
            </span>
          </NavLink>
        ))}
        <button
          onClick={() => setMobile((v) => !v)}
          aria-expanded={mobile}
          aria-label="More navigation"
        >
          <InterfaceIcon name="menu" size={20} />
          <span>More</span>
        </button>
      </nav>
      {capture && (
        <Dialog
          wide
          label="Capture knowledge"
          onClose={() => setCapture(false)}
        >
          <Suspense fallback={<p role="status">Opening capture…</p>}>
            <Capture voice onDone={() => setCapture(false)} />
          </Suspense>
        </Dialog>
      )}
      {palette && (
        <Dialog label="Command palette" onClose={closePalette}>
          <h2 className="sr-only">Search and commands</h2>
          <form
            className="command-form"
            onSubmit={(e) => {
              e.preventDefault();
              run();
            }}
          >
            <button className="icon-btn" type="submit" aria-label="Run command">
              <InterfaceIcon name="search" />
            </button>
            <label className="sr-only" htmlFor="workspace-command">
              Type a command
            </label>
            <input
              id="workspace-command"
              autoFocus
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="I have five minutes"
              autoComplete="off"
            />
            <button
              className="icon-btn command-mic"
              type="button"
              aria-label="Speak a command"
              onClick={() => {
                if (voiceConsent) void speech.start(true);
                else setVoiceOptions((v) => !v);
              }}
            >
              <InterfaceIcon name="mic" />
            </button>
          </form>
          <div className="command-destinations">
            <button
              className="command-suggested"
              onClick={() => run("I have five minutes")}
            >
              <InterfaceIcon name="arrow" />
              <span>Start a 5-minute review</span>
              <small>
                {data?.concepts
                  .slice(0, 2)
                  .map((c) => c.label)
                  .join(", ")}
              </small>
            </button>
            <button onClick={() => run("What am I about to forget?")}>
              <InterfaceIcon name="arrow" />
              <span>Show what I’m about to forget</span>
              <small>{risk} concepts</small>
            </button>
            <button onClick={() => run("Review my weakest subject")}>
              <InterfaceIcon name="arrow" />
              <span>Review my weakest subject</span>
              <small>{weakest?.name ?? "Add notes first"}</small>
            </button>
            {command &&
              DESTINATIONS.filter(([, label]) =>
                label.toLowerCase().includes(command.toLowerCase()),
              ).map(([path, label, icon]) => (
                <button
                  key={path}
                  onClick={() => {
                    navigate("/app/" + path);
                    closePalette();
                  }}
                >
                  <InterfaceIcon name={icon} />
                  <span>{label}</span>
                </button>
              ))}
            {command &&
              data?.concepts
                .filter((c) =>
                  words(command).some((w) => words(c.label).includes(w)),
                )
                .slice(0, 5)
                .map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      navigate("/app/review?concept=" + c.id);
                      closePalette();
                    }}
                  >
                    <InterfaceIcon name="review" />
                    <span>Review {c.label}</span>
                  </button>
                ))}
          </div>
          {voiceOptions && (
            <div className="command-voice-options">
              <label className="check-line">
                <input
                  type="checkbox"
                  checked={voiceConsent}
                  onChange={(e) => setVoiceConsent(e.target.checked)}
                />
                Allow browser speech processing for this command.
              </label>
              <button
                className="btn btn-small"
                onClick={() => void speech.start(voiceConsent)}
              >
                Start microphone
              </button>
              <button className="btn btn-small" onClick={speech.stop}>
                Stop microphone
              </button>
            </div>
          )}
          {(commandError || speech.error) && (
            <p className="note note-info" role="status">
              {commandError || speech.error}
            </p>
          )}
          <p className="command-hint">
            Try “What am I about to forget?” · Enter to run · Esc to close
          </p>
        </Dialog>
      )}
    </div>
  );
}
