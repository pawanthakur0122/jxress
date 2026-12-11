export type IconName =
  | "home"
  | "map"
  | "exams"
  | "review"
  | "ask"
  | "mic"
  | "library"
  | "progress"
  | "settings"
  | "search"
  | "arrow"
  | "play"
  | "hint"
  | "keyboard"
  | "sound"
  | "send"
  | "plus"
  | "upload"
  | "close"
  | "menu"
  | "filter"
  | "exit"
  | "copy"
  | "check"
  | "chevron"
  | "compose"
  | "bell"
  | "trash";
const paths: Record<IconName, string> = {
  home: "m3 10 9-7 9 7v10H15v-7H9v7H3Z",
  map: "M7 7l10 1M7 7l5 11M17 8l-5 10M7 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM17 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM12 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
  exams: "M5 3h14v18H5ZM9 7h6M9 11h6M9 15h4",
  review: "M4 4v6h6M4 10a8 8 0 1 1 0 6",
  ask: "M4 4h16v13H8l-4 4ZM8 8h8M8 12h5",
  mic: "M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8",
  library: "M3 4h4v16H3ZM10 4h4v16h-4ZM17 4l4 1-1 15-4-1Z",
  progress: "M3 3v18h18M7 16v-6M12 16V5M17 16V9",
  settings:
    "M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM16 16l5 5",
  arrow: "M5 12h14M13 6l6 6-6 6",
  copy: "M9 9h11v11H9ZM5 15H4V4h11v1",
  check: "m5 12 5 5 9-10",
  bell: "M6 9a6 6 0 0 1 12 0c0 6 2.5 8 2.5 8h-17S6 15 6 9M10 20.5a2.2 2.2 0 0 0 4 0",
  chevron: "m9 6 6 6-6 6",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  compose: "M12 4H4v16h16v-8M18 3l3 3-9 9H9v-3Z",
  play: "m9 5 11 7-11 7Z",
  hint: "M9 18h6M10 21h4M8 14a6 6 0 1 1 8 0c-1 1-1 2-1 2H9s0-1-1-2",
  keyboard: "M3 6h18v12H3ZM7 10h.01M11 10h.01M15 10h.01M18 10h.01M7 14h10",
  sound: "M3 9h4l5-4v14l-5-4H3ZM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14",
  send: "m3 10 18-7-7 18-3-8ZM11 13l10-10",
  plus: "M12 5v14M5 12h14",
  upload: "M4 17v4h16v-4M12 16V3M6 9l6-6 6 6",
  close: "m6 6 12 12M18 6 6 18",
  menu: "M4 6h16M4 12h16M4 18h16",
  filter: "M4 6h16M7 12h10M10 18h4",
  exit: "M10 4H4v16h6M9 12h12M16 7l5 5-5 5",
};
export function InterfaceIcon({
  name,
  size = 18,
}: {
  name: IconName;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
