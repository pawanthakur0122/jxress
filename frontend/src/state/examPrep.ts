// Client-side store for exam prep (exam dates, past-paper hits, teach-back scores).
// Kept in localStorage for the prototype; the shape maps 1:1 to a future
// `exam_prep` collection keyed by user id.
import { useCallback, useEffect, useState } from "react";

export interface ExamPrepState {
  /** courseId -> { label, ISO date } */
  exams: Record<string, { label: string; date: string }>;
  /** courseId -> raw pasted papers (kept so the mapping can be re-run) */
  papers: Record<string, string>;
  /** conceptId -> question count across that course's papers */
  pyqHits: Record<string, number>;
  /** conceptId -> latest teach-back score 0..1 */
  teachBack: Record<string, { score: number; at: string }>;
}

const KEY = "examprep:v1";
const EMPTY: ExamPrepState = { exams: {}, papers: {}, pyqHits: {}, teachBack: {} };
const EVENT = "examprep-change";

function read(): ExamPrepState {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return EMPTY;
  }
}

export function useExamPrep() {
  const [state, setState] = useState<ExamPrepState>(read);

  // Keep every mounted user of the hook (page + popup) in sync.
  useEffect(() => {
    const sync = () => setState(read());
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);

  const update = useCallback((fn: (s: ExamPrepState) => ExamPrepState) => {
    const next = fn(read());
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable: keep in memory only */
    }
    setState(next);
    window.dispatchEvent(new Event(EVENT));
  }, []);

  return { state, update };
}

/** Drops a removed course and its concepts from the saved exam prep data. */
export function forgetExamPrepCourse(courseId: string, conceptIds: string[]) {
  const state = read();
  delete state.exams[courseId];
  delete state.papers[courseId];
  for (const id of conceptIds) {
    delete state.pyqHits[id];
    delete state.teachBack[id];
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(EVENT));
}
