import type { PaperMatch } from "../../../shared/intelligence";
import { VOICE_PAPER_QUESTIONS_MAX } from "../../../shared/voice";
import type { Workspace } from "../local/types";

const normalize = (text: string) =>
  text.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Saved exam-paper questions linked to a concept: newest paper first, then the
 * highest marks, each wording once.
 */
export function paperQuestionsFor(
  ws: Pick<Workspace, "questions">,
  conceptId: string,
  limit = VOICE_PAPER_QUESTIONS_MAX,
): PaperMatch[] {
  const seen = new Set<string>();
  return ws.questions
    .filter((q) => q.conceptId === conceptId && q.confirmed && q.text.trim())
    .sort((a, b) => b.year - a.year || b.marks - a.marks)
    .filter((q) => {
      const key = normalize(q.text);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}

/** Number of distinct saved paper questions per concept. */
export function paperQuestionCounts(
  ws: Pick<Workspace, "questions">,
): Map<string, number> {
  const keys = new Map<string, Set<string>>();
  for (const q of ws.questions)
    if (q.conceptId && q.confirmed && q.text.trim())
      (
        keys.get(q.conceptId) ??
        keys.set(q.conceptId, new Set()).get(q.conceptId)!
      ).add(normalize(q.text));
  return new Map([...keys].map(([id, set]) => [id, set.size]));
}
