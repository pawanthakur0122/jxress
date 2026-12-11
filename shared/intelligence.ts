import { bounded, DAY, decay } from "./memory";
const STOP = new Set(
  "a an and are as at be been being by can could do does for from has have how if in into is it its of on or that the their then these this those to was were what when which who why will with would your using used also than".split(
    " ",
  ),
);
export const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export const words = (text: string) =>
  normalize(text)
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => (w.length > 4 ? w.replace(/s$/, "") : w));
export function similarity(a: string, b: string): number {
  const x = new Set(words(a)),
    y = new Set(words(b));
  if (!x.size || !y.size) return 0;
  return [...x].filter((w) => y.has(w)).length / Math.sqrt(x.size * y.size);
}
export interface Candidate {
  title: string;
  description: string;
  keyIdeas: string[];
  excerpt: string;
  page?: number;
  duplicateId?: string;
}
/** Conservative extraction: headings and definition sentences, copied from the actual source. */
export function extract(
  text: string,
  existing: { id: string; label: string }[] = [],
): Candidate[] {
  const clean = text.replace(/\r/g, "").trim().slice(0, 150_000);
  if (clean.length < 12) return [];
  const blocks = clean
    .split(/\n(?=\s*(?:#{1,4}\s|[A-Z][^\n]{0,75}:))|\n\s*\n/)
    .filter(Boolean);
  const candidates: Candidate[] = [];
  for (const block of blocks) {
    const lines = block.trim().split("\n");
    const heading = lines[0]
      .replace(/^#+\s*/, "")
      .replace(/:$/, "")
      .trim();
    const definition = block.match(
      /^\s*([^.!?\n:]{3,65}?)\s+(?:is|are|refers to|means)\s+/im,
    );
    const hasHeading =
      /^#|^[^\n]{3,65}:\s*(?:\n|$)/.test(block.trim()) ||
      (lines.length > 1 && heading.length < 65 && !/[.!?]$/.test(heading));
    const title = hasHeading
      ? heading
      : (definition?.[1]?.trim() ??
        block
          .trim()
          .split(/[.!?\n]/)[0]
          .split(/\s+/)
          .slice(0, 7)
          .join(" "));
    const description =
      (hasHeading ? lines.slice(1).join("\n") : block).trim() || block.trim();
    if (!title || description.length < 10) continue;
    if (candidates.some((c) => normalize(c.title) === normalize(title)))
      continue;
    const duplicate = existing.find(
      (c) =>
        normalize(c.label) === normalize(title) ||
        similarity(c.label, title) > 0.86,
    );
    candidates.push({
      title: title.slice(0, 100),
      description: description.slice(0, 3000),
      keyIdeas: description
        .split(/(?<=[.!?])\s+|\n[-*]\s*/)
        .map((s) => s.trim())
        .filter((s) => s.length > 10)
        .slice(0, 5),
      excerpt: block.trim().slice(0, 3000),
      duplicateId: duplicate?.id,
    });
    if (candidates.length >= 50) break;
  }
  return candidates;
}
export interface Assessment {
  score: number;
  covered: string[];
  missing: string[];
  misconceptions: string[];
  feedback: string;
  followUp: string;
  method: "deterministic" | "gemini" | "local-model";
  evidenceConfidence: number;
}
const SYNONYMS: Record<string, string[]> = {
  index: ["lookup", "b tree", "search tree"],
  transaction: ["atomic", "commit", "rollback"],
  cache: ["caching", "cached"],
  expiration: ["expire", "ttl", "expires"],
  isolation: ["concurrent", "concurrency"],
  deadlock: ["circular wait", "hold and wait"],
  latency: ["delay", "response time"],
};
export function assess(
  answer: string,
  ideas: string[],
  title: string,
): Assessment {
  const tokens = new Set(words(answer));
  const covers = (idea: string) => {
    const terms = [...new Set(words(idea))];
    if (!terms.length) return false;
    let count = 0;
    for (const term of terms)
      if (
        tokens.has(term) ||
        SYNONYMS[term]?.some((s) => normalize(answer).includes(s))
      )
        count++;
    return count / terms.length >= 0.45 && count >= Math.min(2, terms.length);
  };
  const covered = ideas.filter(covers),
    missing = ideas.filter((i) => !covers(i));
  const misconceptions: string[] = [];
  if (/\b(no|not|never|always)\b/i.test(answer))
    misconceptions.push(
      "This answer contains an absolute or negation. Check it against the source; phrase matching cannot validate that claim.",
    );
  // No length, grammar, accent or speaking-speed bonuses.
  const score = ideas.length ? covered.length / ideas.length : 0;
  return {
    score,
    covered,
    missing,
    misconceptions,
    feedback:
      "Approximate source-phrase assessment. Inspect the matched ideas and correct the result if needed; keyword overlap cannot establish conceptual correctness.",
    followUp: missing.length
      ? `How does this idea apply to ${title}: ${missing[0]}?`
      : `Give a concrete application of ${title} and explain its limitations.`,
    method: "deterministic",
    evidenceConfidence: ideas.length ? 0.4 : 0,
  };
}
export interface MatchConcept {
  id: string;
  label: string;
  description?: string;
}
export interface PaperMatch {
  id: string;
  text: string;
  conceptId: string | null;
  confidence: number;
  confirmed: boolean;
  year: number;
  marks: number;
  source: string;
}
export function questions(text: string): string[] {
  const separated = text.replace(
    /(?:^|\n)\s*(?:Q(?:uestion)?\s*)?\d+[.)]\s*|\bQ(?:uestion)?\s*\d+[.)]\s*/gi,
    "\n",
  );
  return separated
    .split(/\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 10);
}
/** TF-IDF cosine with exact title/acronym boosts; no invented next-exam probabilities. */
export function matchPaper(
  text: string,
  concepts: MatchConcept[],
  year: number,
  source: string,
): PaperMatch[] {
  const corpus = concepts.map((c) =>
    words(c.label + " " + (c.description ?? "")),
  );
  const frequencies = new Map<string, number>();
  for (const document of corpus)
    for (const term of new Set(document))
      frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
  const idf = (term: string) =>
    Math.log(1 + (corpus.length + 1) / (1 + (frequencies.get(term) ?? 0)));
  const vector = (terms: string[]) => {
    const counts = new Map<string, number>();
    for (const term of terms)
      counts.set(term, (counts.get(term) ?? 0) + idf(term));
    return counts;
  };
  const vectors = corpus.map(vector);
  return questions(text)
    .slice(0, 200)
    .map((q, i) => {
      const v = vector(words(q));
      let best = -1,
        bestScore = 0;
      concepts.forEach((c, j) => {
        const norm = (a: Map<string, number>) =>
          Math.sqrt([...a.values()].reduce((s, x) => s + x * x, 0));
        const cosine =
          [...v].reduce(
            (sum, [term, val]) => sum + val * (vectors[j].get(term) ?? 0),
            0,
          ) / Math.max(0.0001, norm(v) * norm(vectors[j]));
        const acronym = c.label
          .split(/\s+/)
          .filter((w) => !STOP.has(w.toLowerCase()))
          .map((w) => w[0])
          .join("")
          .toLowerCase();
        const exact = normalize(q).includes(normalize(c.label));
        const acronymMatch =
          acronym.length >= 2 && normalize(q).split(" ").includes(acronym);
        const score = Math.min(
          0.98,
          Math.max(cosine, exact ? 0.92 : 0, acronymMatch ? 0.75 : 0),
        );
        if (score > bestScore) {
          best = j;
          bestScore = score;
        }
      });
      return {
        id: `question-${i}`,
        text: q,
        conceptId: bestScore >= 0.28 ? concepts[best].id : null,
        confidence: bestScore,
        confirmed: false,
        year,
        marks: Number(q.match(/\[(\d+)\s*(?:marks?)?\]/i)?.[1] ?? 1),
        source,
      };
    });
}
export interface PlanConcept {
  id: string;
  label: string;
  retention: number;
  stability: number;
  confidence: number | null;
  connectionCount: number;
  courseId: string;
}
export interface PlanExam {
  date: string;
  courseIds: string[];
  syllabus?: string;
}
export function plan(
  concepts: PlanConcept[],
  exams: PlanExam[],
  hits: Record<string, number>,
  budget: number,
  now = Date.now(),
) {
  let remaining = bounded(budget, 0, 240);
  const ranked = concepts
    .map((c) => {
      const exam = exams
        .filter(
          (e) => e.courseIds.includes(c.courseId) && Date.parse(e.date) >= now,
        )
        .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))[0];
      const days = exam ? Math.max(0, (Date.parse(exam.date) - now) / DAY) : 7;
      const projected = decay(days, c.stability, c.retention);
      const history = bounded((hits[c.id] ?? 0) / 4);
      const gap = c.confidence === null ? 0.5 : 1 - c.confidence;
      const priority =
        0.35 * (1 - projected) +
        0.25 * history +
        0.2 * gap +
        0.15 / (1 + days / 7) +
        0.05 * bounded(c.connectionCount / 6);
      const minutes = c.confidence !== null && c.confidence < 0.5 ? 5 : 3;
      const reasons = [
        `${Math.round(projected * 100)}% estimated retention ${exam ? "on exam day" : "in one week"}`,
        c.confidence === null
          ? "understanding not yet assessed"
          : `${Math.round(c.confidence * 100)}% latest assessment`,
        ...(hits[c.id]
          ? [`appeared in ${hits[c.id]} historical questions`]
          : []),
      ];
      return {
        concept: c,
        priority,
        minutes,
        reasons,
        projected,
        examDate: exam?.date,
      };
    })
    .sort(
      (a, b) =>
        b.priority - a.priority || a.concept.id.localeCompare(b.concept.id),
    );
  return ranked.filter((item) => {
    if (item.minutes > remaining) return false;
    remaining -= item.minutes;
    return true;
  });
}
export type Intent =
  | {
      type: "OPEN_PAGE";
      page:
        | "home"
        | "map"
        | "exams"
        | "review"
        | "voice"
        | "library"
        | "progress"
        | "settings"
        | "ask";
    }
  | { type: "START_TIMED_REVIEW"; minutes: number }
  | { type: "FIND_CONCEPT"; query: string }
  | { type: "OPEN_AT_RISK_CONCEPTS" }
  | { type: "OPEN_VOICE_CAPTURE" }
  | { type: "STOP_SESSION" }
  | { type: "START_VIVA" }
  | { type: "SHOW_RELATIONSHIPS"; query: string };
export function intent(text: string): Intent | null {
  const t = normalize(text);
  if (/^(stop|end|cancel)( the)? session$/.test(t))
    return { type: "STOP_SESSION" };
  if (/(new memory|voice capture|capture|add a new)/.test(t))
    return { type: "OPEN_VOICE_CAPTURE" };
  if (/viva/.test(t)) return { type: "START_VIVA" };
  if (/(about to forget|vulnerable|at risk)/.test(t))
    return { type: "OPEN_AT_RISK_CONCEPTS" };
  const duration = t.match(/(3|5|10|20|three|five|ten|twenty) minute/);
  if (duration) {
    const n =
      Number(duration[1]) ||
      ({ three: 3, five: 5, ten: 10, twenty: 20 } as Record<string, number>)[
        duration[1]
      ];
    return { type: "START_TIMED_REVIEW", minutes: n };
  }
  if (/connect |relationship/.test(t))
    return {
      type: "SHOW_RELATIONSHIPS",
      query: t.replace(/connect |show relationships (for )?/g, ""),
    };
  if (/(forgot|find|search)/.test(t))
    return {
      type: "FIND_CONCEPT",
      query: t.replace(/i forgot( how)?|find|search( for)?/g, "").trim(),
    };
  if (/learn.*last week|history/.test(t))
    return { type: "OPEN_PAGE", page: "progress" };
  if (/weakest subject/.test(t)) return { type: "OPEN_PAGE", page: "review" };
  const pages: Record<string, Intent & { type: "OPEN_PAGE" }> = {};
  for (const page of [
    "home",
    "map",
    "exams",
    "review",
    "voice",
    "library",
    "progress",
    "settings",
    "ask",
  ] as const)
    pages[page] = { type: "OPEN_PAGE", page };
  const alias = t
    .replace(/^(open|go to|show)( my| the)? /, "")
    .replace("ask ai", "ask")
    .replace("exam prep", "exams")
    .replace("knowledge map", "map");
  return (
    pages[alias] ??
    (/important.*exam/.test(t) ? { type: "OPEN_PAGE", page: "exams" } : null)
  );
}
