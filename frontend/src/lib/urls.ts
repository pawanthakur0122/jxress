/** Paths inside a project site such as username.github.io/jxress/. */
export function appPath(path: string) {
  return import.meta.env.BASE_URL + path.replace(/^\/+/, "");
}

export function appUrl(path: string) {
  return new URL(appPath(path), window.location.origin).href;
}

/** GitHub Pages serves static files; an optional AI server lives on another origin. */
export function aiUrl(path: string) {
  const base = (import.meta.env.VITE_AI_API_BASE_URL ?? "").replace(/\/+$/, "");
  return base + path;
}
