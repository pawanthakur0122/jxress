import { MEMORY, nextReview } from "../../../shared/memory";
import { normalize, type PaperMatch } from "../../../shared/intelligence";
import type { PaperAnalysis, PaperConcept } from "../../../shared/paper";
import type { AppNotification, LocalConcept, Workspace } from "../local/types";
import { memoryStatus } from "../features/presentation";
import { currentConcept } from "../local/store";
import { percent } from "../features/common";

/** Map colours: green needs no revision, yellow and red do. */
export type PaperStatus = "strong" | "soon" | "now";
export function paperStatus(retention: number): PaperStatus {
  const status = memoryStatus(retention);
  return status === "strong" ? "strong" : status === "risk" ? "now" : "soon";
}
export const STATUS_LABEL: Record<PaperStatus, string> = {
  strong: "No need to revise",
  soon: "Revise soon",
  now: "Revise now",
};

export interface PaperRow {
  key: string;
  title: string;
  /** The concept on the map; null while the concept has no course yet. */
  conceptId: string | null;
  courseId: string | null;
  isNew: boolean;
  source: PaperConcept;
}

export interface AppliedPaper {
  name: string;
  sourceId: string;
  added: string[];
  rows: PaperRow[];
}

const NOTIFICATION_LIMIT = 60;

/** Adds notifications, replacing older ones with the same key, newest first. */
export function notify(
  ws: Workspace,
  items: Omit<AppNotification, "id" | "at" | "read">[],
  at = new Date().toISOString(),
) {
  const keys = new Set(items.map((n) => n.key));
  ws.notifications = [
    ...items.map((n) => ({ ...n, id: crypto.randomUUID(), at, read: false })),
    ...(ws.notifications ?? []).filter((n) => !keys.has(n.key)),
  ].slice(0, NOTIFICATION_LIMIT);
}

function newConcept(
  ws: Workspace,
  c: PaperConcept,
  courseId: string,
  sourceId: string,
  at: string,
): LocalConcept {
  const existing = ws.concepts.find(
    (x) => x.courseId === courseId && normalize(x.label) === normalize(c.title),
  );
  if (existing) return existing;
  const concept: LocalConcept = {
    id: crypto.randomUUID(),
    courseId,
    label: c.title.slice(0, 100),
    description:
      c.description ||
      `Examined in ${c.questions.length} question${c.questions.length === 1 ? "" : "s"}.`,
    keyIdeas: c.keyIdeas.slice(0, 8),
    excerpt: c.questions[0]?.text ?? "",
    sourceId,
    stability: MEMORY.initialStability,
    // Not studied yet: it starts at zero retention, so it shows red and is due now.
    retention: 0,
    initial: 0,
    lastReviewed: at,
    createdAt: at,
    nextReview: nextReview(at, MEMORY.initialStability, 0),
    confidence: null,
    confidenceSource: null,
    connectionCount: 0,
  };
  ws.concepts.push(concept);
  const course = ws.courses.find((k) => k.id === courseId);
  if (course)
    course.conceptCount = ws.concepts.filter(
      (x) => x.courseId === courseId,
    ).length;
  return concept;
}

/**
 * Applies ReCall AI's reading of a paper: adds missing concepts to their courses,
 * records the questions as past-paper evidence and notifies what to revise.
 */
export function applyPaper(
  ws: Workspace,
  analysis: PaperAnalysis,
  paper: { name: string; text: string; year: number },
): AppliedPaper {
  const at = new Date().toISOString(),
    sourceId = crypto.randomUUID(),
    added: string[] = [],
    rows: PaperRow[] = [];
  ws.sources.push({
    id: sourceId,
    name: paper.name.slice(0, 200),
    text: (
      paper.text ||
      analysis.concepts
        .flatMap((c) => c.questions.map((q) => q.text))
        .join("\n")
    ).slice(0, 150_000),
    type: "exam-paper",
    createdAt: at,
  });
  for (const c of analysis.concepts) {
    const matched = c.matchId
      ? ws.concepts.find((x) => x.id === c.matchId)
      : undefined;
    let concept = matched;
    if (!concept && c.courseId && ws.courses.some((k) => k.id === c.courseId)) {
      const before = ws.concepts.length;
      concept = newConcept(ws, c, c.courseId, sourceId, at);
      if (ws.concepts.length > before) added.push(concept.id);
    }
    rows.push({
      key: crypto.randomUUID(),
      title: concept?.label ?? c.title,
      conceptId: concept?.id ?? null,
      courseId: concept?.courseId ?? null,
      isNew: !!concept && added.includes(concept.id),
      source: c,
    });
  }
  recordQuestions(ws, rows, paper);
  notifyPaper(ws, rows, paper.name);
  return { name: paper.name, sourceId, added, rows };
}

/** Places a concept that fitted no course into the course the learner chose. */
export function placeConcept(
  ws: Workspace,
  applied: AppliedPaper,
  rowKey: string,
  courseId: string,
  year: number,
): AppliedPaper {
  const row = applied.rows.find((r) => r.key === rowKey);
  if (!row || row.conceptId || !ws.courses.some((k) => k.id === courseId))
    return applied;
  const before = ws.concepts.length;
  const concept = newConcept(
    ws,
    row.source,
    courseId,
    applied.sourceId,
    new Date().toISOString(),
  );
  const isNew = ws.concepts.length > before;
  const placed: PaperRow = {
    ...row,
    title: concept.label,
    conceptId: concept.id,
    courseId,
    isNew,
  };
  recordQuestions(ws, [placed], { name: applied.name, year }, false);
  notifyPaper(ws, [placed], applied.name);
  return {
    ...applied,
    added: isNew ? [...applied.added, concept.id] : applied.added,
    rows: applied.rows.map((r) => (r.key === rowKey ? placed : r)),
  };
}

/** Removes what a paper added: its new concepts, its questions, its source and its notifications. */
export function undoPaper(ws: Workspace, applied: AppliedPaper) {
  const added = new Set(applied.added);
  ws.concepts = ws.concepts.filter((c) => !added.has(c.id));
  ws.edges = ws.edges.filter(
    (e) => !added.has(e.source) && !added.has(e.target),
  );
  ws.questions = ws.questions.filter((q) => q.source !== applied.name);
  ws.sources = ws.sources.filter((s) => s.id !== applied.sourceId);
  ws.notifications = (ws.notifications ?? []).filter(
    (n) => !n.key.startsWith(`paper:${applied.name}:`),
  );
  for (const course of ws.courses)
    course.conceptCount = ws.concepts.filter(
      (c) => c.courseId === course.id,
    ).length;
}

function recordQuestions(
  ws: Workspace,
  rows: PaperRow[],
  paper: { name: string; year: number },
  replace = true,
) {
  if (replace)
    ws.questions = ws.questions.filter((q) => q.source !== paper.name);
  const seen = new Set(
    ws.questions
      .filter((q) => q.source === paper.name)
      .map((q) => normalize(q.text)),
  );
  for (const row of rows)
    for (const q of row.source.questions) {
      const key = normalize(q.text);
      if (seen.has(key)) {
        // A question saved as unmatched gets its concept once the learner places it.
        const earlier = ws.questions.find(
          (x) =>
            x.source === paper.name && !x.conceptId && normalize(x.text) === key,
        );
        if (earlier && row.conceptId) {
          earlier.conceptId = row.conceptId;
          earlier.confidence = 1;
          earlier.confirmed = true;
        }
        continue;
      }
      seen.add(key);
      const match: PaperMatch = {
        id: crypto.randomUUID(),
        text: q.text,
        conceptId: row.conceptId,
        confidence: row.conceptId ? 1 : 0,
        confirmed: !!row.conceptId,
        year: paper.year,
        marks: q.marks ?? 0,
        source: paper.name,
      };
      ws.questions.push(match);
    }
}

function notifyPaper(ws: Workspace, rows: PaperRow[], name: string) {
  const items: Omit<AppNotification, "id" | "at" | "read">[] = [],
    strong: string[] = [];
  for (const row of rows) {
    const concept = row.conceptId
      ? ws.concepts.find((c) => c.id === row.conceptId)
      : undefined;
    if (!concept) continue;
    const asked = `asked in ${name}`;
    if (row.isNew) {
      items.push({
        key: `paper:${name}:new:${concept.id}`,
        tone: "red",
        title: `Learn ${concept.label}`,
        body: `New on your map · ${asked}`,
        href: `/app/review?concept=${concept.id}`,
      });
      continue;
    }
    // Stored retention is as of the last review; notify with today's estimate.
    const retention = currentConcept(concept).retention,
      status = paperStatus(retention);
    if (status === "strong") strong.push(concept.label);
    else
      items.push({
        key: `paper:${name}:revise:${concept.id}`,
        tone: status === "now" ? "red" : "yellow",
        title: `${STATUS_LABEL[status]}: ${concept.label}`,
        body: `${percent(retention)} retention · ${asked}`,
        href: `/app/review?concept=${concept.id}`,
      });
  }
  if (strong.length)
    items.push({
      key: `paper:${name}:strong:${strong.join("|")}`,
      tone: "green",
      title: `No need to revise ${strong.length === 1 ? strong[0] : `${strong.length} concepts`}`,
      body: `${strong.slice(0, 4).join(", ")}${strong.length > 4 ? "…" : ""} · strong retention`,
      href: "/app/map",
    });
  // Most urgent first.
  const order = { red: 0, yellow: 1, info: 2, green: 3 };
  notify(
    ws,
    items.sort((a, b) => order[a.tone] - order[b.tone]),
  );
}
