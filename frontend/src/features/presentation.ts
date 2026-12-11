export function shortCourse(name: string): string {
  const aliases: Record<string, string> = {
    "Database Management Systems": "DBMS",
    "Computer Networks": "Networks",
    "Operating Systems": "OS",
    "Backend Engineering": "Backend Engineering",
  };
  return aliases[name] ?? name;
}
export function memoryStatus(
  retention: number,
  assessed = true,
): "unknown" | "risk" | "declining" | "moderate" | "strong" {
  return !assessed
    ? "unknown"
    : retention < 0.4
      ? "risk"
      : retention < 0.6
        ? "declining"
        : retention < 0.75
          ? "moderate"
          : "strong";
}
