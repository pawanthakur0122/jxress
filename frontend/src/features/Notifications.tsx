import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { InterfaceIcon } from "../components/InterfaceIcon";
import { mutate, useWorkspace } from "../local/store";

function ago(iso: string, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

/** A minimal bell: unread count, and a panel of what to revise. */
export function NotificationBell() {
  const { data } = useWorkspace(),
    navigate = useNavigate(),
    panelId = useId(),
    headingId = useId(),
    [open, setOpen] = useState(false),
    [error, setError] = useState(""),
    wrapper = useRef<HTMLDivElement>(null),
    button = useRef<HTMLButtonElement>(null);
  const items = data?.notifications ?? [],
    unread = items.filter((n) => !n.read).length;
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!wrapper.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  const save = (change: Parameters<typeof mutate>[0]) =>
    void mutate(change).catch((e) => setError((e as Error).message));
  const markRead = (ids?: string[]) =>
    save((w) => {
      for (const n of w.notifications ?? [])
        if (!ids || ids.includes(n.id)) n.read = true;
    });
  return (
    <div className="notify" ref={wrapper}>
      <button
        ref={button}
        className="icon-btn notify-button"
        aria-label={
          unread ? `Notifications, ${unread} unread` : "Notifications"
        }
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <InterfaceIcon name="bell" size={18} />
        {unread > 0 && (
          <span className="notify-badge" aria-hidden="true">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <section
          id={panelId}
          className="notify-panel"
          aria-labelledby={headingId}
        >
          <header className="notify-head">
            <h2 id={headingId}>Notifications</h2>
            {unread > 0 && (
              <button className="text-button" onClick={() => markRead()}>
                Mark all as read
              </button>
            )}
          </header>
          {items.length === 0 ? (
            <p className="notify-empty">
              You’re all caught up. Check a question paper in Exam Prep to see
              what to revise.
            </p>
          ) : (
            <ul className="notify-list">
              {items.map((n) => (
                <li key={n.id}>
                  <button
                    className={`notify-item${n.read ? "" : " unread"}`}
                    onClick={() => {
                      markRead([n.id]);
                      setOpen(false);
                      if (n.href) navigate(n.href);
                    }}
                  >
                    <i className={`notify-dot ${n.tone}`} aria-hidden="true" />
                    <span className="notify-copy">
                      <strong>
                        {!n.read && <span className="sr-only">Unread: </span>}
                        {n.title}
                      </strong>
                      <small>{n.body}</small>
                    </span>
                    <time dateTime={n.at}>{ago(n.at)}</time>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {items.length > 0 && (
            <footer className="notify-foot">
              <button
                className="text-button"
                onClick={() =>
                  save((w) => {
                    w.notifications = [];
                  })
                }
              >
                Clear all
              </button>
            </footer>
          )}
          {error && (
            <p className="note note-error" role="status">
              {error}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
