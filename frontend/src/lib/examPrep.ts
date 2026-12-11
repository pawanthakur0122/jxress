import { decay } from "../../../shared/memory";
// Exam prep: three additions on top of the learning model.
//   1. Exam-day forecast  - project each concept's retention forward to the exam date.
//   2. Past-paper weights - map previous-year questions to concepts ("high-yield").
//   3. Teach-back scoring - score a learner's own explanation (mocked; swap for an LLM call).
// All pure functions so they can move to the backend unchanged.
import { FORGET_THRESHOLD, type ConceptNode } from "../contracts";

const DAY_MS = 86_400_000;

// ---------- 1. Exam-day forecast ----------

/** Same curve as the map: R(exam) = R(now) * e^(-days/S). Never projects backwards. */
export function retentionOnDate(node: Pick<ConceptNode, "retention" | "stability">, examIso: string, now = Date.now()): number {
  const days = Math.max(0, (Date.parse(examIso) - now) / DAY_MS);
  return decay(days, node.stability, node.retention);
}

/** Last day a review still lands before the concept drops below 50%; null if it is already below. */
export function reviewByDate(node: Pick<ConceptNode, "retention" | "stability">, now = Date.now()): Date | null {
  if (node.retention <= FORGET_THRESHOLD) return null;
  const days = node.stability * Math.log(node.retention / FORGET_THRESHOLD);
  return new Date(now + days * DAY_MS);
}

export function daysUntil(iso: string, now = Date.now()): number {
  return Math.ceil((Date.parse(iso) - now) / DAY_MS);
}

/** Priority for exam prep: how much will be lost by exam day, boosted by how often it is asked. */
export function examPriority(projected: number, pyqHits: number): number {
  return (1 - projected) * (1 + 0.5 * Math.min(pyqHits, 4));
}

// ---------- 2. Past-paper (PYQ) mapping ----------

const STOP = new Set(["the", "of", "a", "an", "to", "in", "on", "for", "with", "using", "via", "intro"]);
const SOFT = new Set(["search", "problems", "problem", "classifier", "computation", "calculation", "method"]);

function norm(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/(\w)-(\w)/g, "$1$2") // q-learning -> qlearning, state-space -> statespace
    .replace(/[^a-z0-9*]+/g, " ");
}
const stem = (w: string) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w);
const tokens = (text: string) => norm(text).split(" ").filter(Boolean).map(stem);

interface Matcher {
  phrases: string[][]; // any phrase whose tokens all appear in a question counts
  acronym: string | null;
}

/** Turns "Constraint Satisfaction Problems" into phrases + the acronym "csp". */
export function matcherFor(label: string): Matcher {
  const paren = label.match(/\(([^)]+)\)/)?.[1];
  const base = label.replace(/\([^)]*\)/g, " ");
  const parts = base.split(/\band\b/i).concat(paren ? [paren] : []);
  const phrases = parts
    .map((p) => tokens(p).filter((t) => !STOP.has(t)))
    .map((ts) => {
      const hard = ts.filter((t) => !SOFT.has(t));
      return hard.length ? hard : ts;
    })
    .filter((ts) => ts.length > 0);
  const words = norm(base).split(" ").filter((w) => w && !STOP.has(w));
  const acronym = words.length >= 3 ? words.map((w) => w[0]).join("") : null;
  return { phrases, acronym };
}

/** Splits a pasted paper into questions: one per line, or per "Q1." / "1)" marker. */
export function splitQuestions(paper: string): string[] {
  return paper
    .split(/\n+|(?=\bQ\s*\d+[.):])/i)
    .map((q) => q.replace(/^\s*(Q\s*)?\d+[.):]\s*/i, "").trim())
    .filter((q) => q.length > 8);
}

export interface PyqResult {
  /** conceptId -> number of questions that mention it */
  hits: Record<string, number>;
  /** questions no concept matched: candidates for "your notes don't cover this" */
  unmatched: string[];
  total: number;
}

export function mapPaper(paper: string, concepts: Pick<ConceptNode, "id" | "label">[]): PyqResult {
  const matchers = concepts.map((c) => ({ id: c.id, m: matcherFor(c.label) }));
  const hits: Record<string, number> = {};
  const unmatched: string[] = [];
  const questions = splitQuestions(paper);
  for (const q of questions) {
    const words = new Set(tokens(q));
    let any = false;
    for (const { id, m } of matchers) {
      const ok = m.phrases.some((p) => p.every((t) => words.has(t))) || (m.acronym !== null && words.has(m.acronym));
      if (ok) {
        hits[id] = (hits[id] ?? 0) + 1;
        any = true;
      }
    }
    if (!any) unmatched.push(q);
  }
  return { hits, unmatched, total: questions.length };
}

export const isHighYield = (hits: number) => hits >= 2;

// ---------- 3. Teach-back (mocked AI) ----------

const COMMON = new Set(
  "about after again also because been before being between both cannot could does doing each every first from have into its just more most much must only other over same should since some such than that their them then there these they this those through under until very what when where which while will with within without would your node nodes value values given using used uses makes make typically usually often instead rather simply".split(
    " ",
  ),
);

/** The reference terms a good explanation should touch, taken from the concept's material. */
export function keyTerms(reference: string, max = 8): string[] {
  const counts = new Map<string, number>();
  for (const w of norm(reference).split(" ")) {
    if (w.length < 5 || COMMON.has(w)) continue;
    const s = stem(w);
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, max)
    .map(([w]) => w);
}

export interface TeachBackResult {
  score: number; // 0..1
  covered: string[];
  missing: string[];
  feedback: string[];
}

/**
 * Mock scorer: 70% key-term coverage, 15% length, 15% for giving an example or "why".
 * Replace with an LLM rubric call (same return shape) when wiring the backend.
 */
export function scoreTeachBack(answer: string, reference: string): TeachBackResult {
  const terms = keyTerms(reference);
  const words = new Set(tokens(answer));
  const covered = terms.filter((t) => words.has(t));
  const missing = terms.filter((t) => !words.has(t));
  const n = answer.trim().split(/\s+/).filter(Boolean).length;
  const coverage = terms.length ? covered.length / terms.length : 0;
  const length = n < 15 ? n / 15 : n > 220 ? 0.7 : 1;
  const hasExample = /\b(for example|e\.g\.|for instance|such as|like when|because|so that)\b/i.test(answer) ? 1 : 0;
  const score = Math.min(1, 0.7 * coverage + 0.15 * length + 0.15 * hasExample);

  const feedback: string[] = [];
  if (n < 15) feedback.push("Too short to show understanding. Aim for 3 to 5 sentences.");
  if (coverage < 0.5) feedback.push("Several core ideas are missing. Check the terms listed below.");
  if (!hasExample) feedback.push("Add a concrete example or a 'because', which separates understanding from recall.");
  if (score >= 0.75) feedback.push("Clear explanation. This counts as understood.");
  return { score, covered, missing, feedback };
}

// ---------- Sample data for the fixture demo ----------

export const SAMPLE_PAPERS: Record<string, string> = {
  cse471: `Q1. Explain how A* search uses g(n) + h(n). When is A* optimal?
Q2. Define an admissible heuristic and give an example for the 8-puzzle.
Q3. Trace minimax on the given game tree and show where alpha-beta pruning cuts branches.
Q4. Formulate map colouring as a constraint satisfaction problem (CSP).
Q5. Write the Bellman equation for an MDP and explain value iteration.
Q6. Compare A* search with uniform-cost search on the given graph.
Q7. Apply Bayes' rule to the medical test example.
Q8. Show the Q-learning update and explain the role of the learning rate.
Q9. Draw the Bayesian network for the burglary-alarm problem.
Q10. Explain the difference between BFS and DFS in state-space search.
Q11. Prove that an admissible heuristic makes A* tree search optimal.
Q12. Explain alpha-beta pruning with best-case move ordering.`,
  cse475: `Q1. Derive the normal equation for linear regression.
Q2. Explain gradient descent and the effect of the learning rate.
Q3. Why does logistic regression use the sigmoid and cross-entropy loss?
Q4. What is overfitting? How does L2 regularization reduce it?
Q5. Describe k-fold cross-validation and why it is used.
Q6. Build a decision tree using information gain on the given table.
Q7. Explain backpropagation for a two-layer neural network.
Q8. Compare naive Bayes with logistic regression.
Q9. Explain regularization in neural networks (dropout, weight decay).
Q10. Use cross-validation to choose the regularization strength.
Q11. Explain support vector machines and the kernel trick.`,
};
