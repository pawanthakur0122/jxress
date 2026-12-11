/** Exam-paper analysis: ReCall AI reads a question paper and finds the concepts it tests. */

export const PAPER_MAX_TEXT = 60_000;
export const PAPER_MAX_PDF_BYTES = 8 * 1024 * 1024;
export const PAPER_MAX_PDF_BASE64 = Math.ceil(PAPER_MAX_PDF_BYTES / 3) * 4;
export const PAPER_MAX_CONCEPTS = 40;
export const PAPER_MAX_QUESTIONS_PER_CONCEPT = 8;

export interface PaperQuestion {
  /** The question as printed, without its number. */
  text: string;
  /** Marks printed next to the question, when there are any. */
  marks: number | null;
}

export interface PaperConcept {
  title: string;
  /** The learner's existing concept that is the same concept, if any. */
  matchId: string | null;
  /** The learner's course this concept belongs to; null when none fits. */
  courseId: string | null;
  /** A short, accurate explanation, used as the description of a new concept. */
  description: string;
  keyIdeas: string[];
  questions: PaperQuestion[];
}

export interface PaperAnalysis {
  concepts: PaperConcept[];
}

const isText = (v: unknown, max: number, min = 0) =>
  typeof v === "string" && v.length >= min && v.length <= max;

export function isPaperAnalysis(value: unknown): value is PaperAnalysis {
  const v = value as PaperAnalysis | null;
  return (
    !!v &&
    typeof v === "object" &&
    Array.isArray(v.concepts) &&
    v.concepts.length <= PAPER_MAX_CONCEPTS &&
    v.concepts.every(
      (c) =>
        !!c &&
        isText(c.title, 100, 1) &&
        (c.matchId === null || isText(c.matchId, 100, 1)) &&
        (c.courseId === null || isText(c.courseId, 100, 1)) &&
        isText(c.description, 2000) &&
        Array.isArray(c.keyIdeas) &&
        c.keyIdeas.length <= 6 &&
        c.keyIdeas.every((k) => isText(k, 300)) &&
        Array.isArray(c.questions) &&
        c.questions.length <= PAPER_MAX_QUESTIONS_PER_CONCEPT &&
        c.questions.every(
          (q) =>
            !!q &&
            isText(q.text, 1000, 1) &&
            (q.marks === null ||
              (typeof q.marks === "number" && q.marks >= 0 && q.marks <= 200)),
        ),
    )
  );
}
