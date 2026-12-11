import { forgetExamPrepCourse } from "../state/examPrep";
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { estimate, adapt, nextReview, MEMORY } from "../../../shared/memory";
import type { Assessment, Candidate } from "../../../shared/intelligence";
import { normalize } from "../../../shared/intelligence";
import { workspaceId } from "./identity";
import { USE_SUPABASE } from "../config";
import {
  deleteCloudWorkspace,
  mutateCloudWorkspace,
  readCloudWorkspace,
} from "../cloud/workspace";
import { emptyWorkspace, seedWorkspace } from "./seed";
import type {
  LocalConcept,
  ReviewEvent,
  ReviewMethod,
  Source,
  Workspace,
} from "./types";
let database: Promise<IDBDatabase> | null = null;
export function db(): Promise<IDBDatabase> {
  return (database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("recall-workspaces", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("workspaces", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      database = null;
      reject(
        new Error(
          "Local storage could not be opened. Enable browser storage or use a different browser.",
        ),
      );
    };
  }));
}
export const CHANGE = "recall-workspace-change";
/** All writes are serialized IndexedDB read/write transactions, including event + state together. */
export async function mutate<T>(
  fn: (workspace: Workspace) => T,
  id = workspaceId(),
): Promise<T> {
  if (USE_SUPABASE) {
    const result = await mutateCloudWorkspace(id, fn);
    window.dispatchEvent(new Event(CHANGE));
    return result;
  }
  const database = await db();
  return new Promise((resolve, reject) => {
    const tx = database.transaction("workspaces", "readwrite"),
      store = tx.objectStore("workspaces");
    let result: T;
    const request = store.get(id);
    request.onsuccess = () => {
      try {
        const ws: Workspace =
          request.result ??
          (id === "sample" ? seedWorkspace(id) : emptyWorkspace(id));
        result = fn(ws);
        store.put(ws);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    };
    tx.oncomplete = () => {
      window.dispatchEvent(new Event(CHANGE));
      resolve(result);
    };
    tx.onerror = () =>
      reject(
        new Error(
          "Changes could not be saved. Browser storage may be full. Export your workspace before clearing storage.",
        ),
      );
    tx.onabort = () =>
      reject(new Error("The change was not saved. Please retry."));
  });
}
export async function readWorkspace(id = workspaceId()): Promise<Workspace> {
  if (USE_SUPABASE) return (await readCloudWorkspace(id)).document;
  const database = await db();
  const result = await new Promise<Workspace | undefined>((resolve, reject) => {
    const request = database
      .transaction("workspaces")
      .objectStore("workspaces")
      .get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  if (result) return result;
  await mutate(() => undefined, id);
  return readWorkspace(id);
}
export function currentConcept(
  c: LocalConcept,
  now = Date.now(),
): LocalConcept {
  return {
    ...c,
    retention: estimate(c.lastReviewed, c.stability, now, c.initial),
  };
}
export async function snapshot(id = workspaceId()): Promise<Workspace> {
  const ws = await readWorkspace(id);
  return { ...ws, concepts: ws.concepts.map((c) => currentConcept(c)) };
}
interface WorkspaceState {
  data: Workspace | null;
  error: string;
  reload: () => void;
}
const WorkspaceContext = createContext<WorkspaceState | null>(null);

/** One session-scoped snapshot and refresh timer shared by every workspace page. */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const id = workspaceId();
  const [data, setData] = useState<Workspace | null>(null),
    [error, setError] = useState("");
  const mounted = useRef(false),
    pending = useRef(false),
    queued = useRef(false),
    epoch = useRef(0);
  const loadRef = useRef<() => void>(() => {});
  const reload = useCallback(() => {
    if (pending.current) {
      queued.current = true;
      return;
    }
    pending.current = true;
    const version = epoch.current;
    void snapshot(id)
      .then((d) => {
        if (!mounted.current || version !== epoch.current) return;
        setData(d);
        setError("");
      })
      .catch((e) => {
        if (mounted.current && version === epoch.current) setError(e.message);
      })
      .finally(() => {
        pending.current = false;
        if (mounted.current && queued.current) {
          queued.current = false;
          loadRef.current();
        }
      });
  }, [id]);
  loadRef.current = reload;
  useEffect(() => {
    mounted.current = true;
    const changed = () => {
      epoch.current++;
      reload();
    };
    reload();
    window.addEventListener(CHANGE, changed);
    const timer = setInterval(reload, 60_000);
    return () => {
      mounted.current = false;
      epoch.current++;
      clearInterval(timer);
      window.removeEventListener(CHANGE, changed);
    };
  }, [reload]);
  const value = useMemo(() => ({ data, error, reload }), [data, error, reload]);
  return createElement(WorkspaceContext.Provider, { value }, children);
}
export function useWorkspace() {
  const state = useContext(WorkspaceContext);
  if (!state)
    throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return state;
}
export async function saveKnowledge(
  name: string,
  source: Omit<Source, "id" | "createdAt">,
  candidates: Candidate[],
  courseId?: string,
  relationships: { index: number; target: string }[] = [],
) {
  return mutate((ws) => {
    const at = new Date().toISOString();
    if (!name.trim() || name.length > 100)
      throw new Error("Enter a course name of up to 100 characters.");
    if (!candidates.length || candidates.length > 50)
      throw new Error("Confirm between 1 and 50 concepts.");
    const id = courseId ?? crypto.randomUUID();
    if (courseId && !ws.courses.some((c) => c.id === courseId))
      throw new Error("Course does not belong to this workspace.");
    const sourceId = crypto.randomUUID();
    ws.sources.push({ ...source, id: sourceId, createdAt: at });
    if (!courseId)
      ws.courses.push({
        id,
        name: name.trim(),
        conceptCount: 0,
        status: "ready",
        error: null,
        createdAt: at,
        semester: null,
        industrySkills: [],
        skillsSummary: "",
      });
    const saved: LocalConcept[] = [],
      byIndex = new Map<number, LocalConcept>();
    for (const [candidateIndex, candidate] of candidates.entries()) {
      if (!candidate.title.trim() || !candidate.description.trim())
        throw new Error(
          "Every concept needs a title and source-backed description.",
        );
      if (
        ws.concepts.some(
          (c) =>
            c.courseId === id &&
            normalize(c.label) === normalize(candidate.title),
        )
      )
        continue;
      const concept: LocalConcept = {
        id: crypto.randomUUID(),
        courseId: id,
        label: candidate.title.trim().slice(0, 100),
        description: candidate.description.slice(0, 6000),
        keyIdeas: candidate.keyIdeas.filter(Boolean).slice(0, 8),
        excerpt: candidate.excerpt,
        sourceId,
        page: candidate.page,
        stability: MEMORY.initialStability,
        retention: 1,
        initial: 1,
        lastReviewed: at,
        createdAt: at,
        nextReview: nextReview(at, MEMORY.initialStability),
        confidence: null,
        confidenceSource: null,
        connectionCount: 0,
      };
      ws.concepts.push(concept);
      saved.push(concept);
      byIndex.set(candidateIndex, concept);
    }
    if (!saved.length)
      throw new Error(
        "These concept titles already exist in this course. Edit them in Library.",
      );
    for (const relation of relationships) {
      const from = byIndex.get(relation.index),
        target = ws.concepts.find((c) => c.id === relation.target);
      if (from && target && from.id !== target.id)
        ws.edges.push({
          source: from.id,
          target: target.id,
          relationType:
            from.courseId === target.courseId ? "related" : "cross-course",
          isCrossCourse: from.courseId !== target.courseId,
        });
    }
    for (const c of ws.concepts)
      c.connectionCount = ws.edges.filter(
        (e) => e.source === c.id || e.target === c.id,
      ).length;
    ws.courses.find((c) => c.id === id)!.conceptCount = ws.concepts.filter(
      (c) => c.courseId === id,
    ).length;
    ws.draft = "";
    return { courseId: id, concepts: saved };
  });
}
export async function commitReview(input: {
  voicePractice?: { sessionId: string; topicLabel: string };
  language?: string;
  question?: string;
  id: string;
  conceptId: string;
  method: ReviewMethod;
  result: Assessment;
  answer: string;
  hints: number;
  revealed: boolean;
  duration: number;
  selfScore?: number;
}) {
  return mutate((ws) => {
    const old = ws.reviews.find((e) => e.id === input.id);
    const concept = ws.concepts.find((c) => c.id === input.conceptId);
    if (!concept) throw new Error("Concept not found in this workspace.");
    if (old) {
      if (old.conceptId !== input.conceptId)
        throw new Error("Review identifier conflict.");
      return currentConcept(concept);
    }
    const score = input.selfScore ?? input.result.score;
    if (!Number.isFinite(score) || score < 0 || score > 1)
      throw new Error("Review score must be between 0 and 1.");
    const predicted = currentConcept(concept).retention,
      previousStability = concept.stability,
      update = adapt(previousStability, score, input.hints, input.revealed),
      at = new Date().toISOString();
    const event: ReviewEvent = {
      ...(input.method === "voice-recall" ? { assessment: input.result } : {}),
      ...(input.language ? { language: input.language } : {}),
      ...(input.question ? { question: input.question.slice(0, 1000) } : {}),
      id: input.id,
      userId: ws.id,
      conceptId: concept.id,
      method: input.method,
      at,
      score,
      hints: input.hints,
      revealed: input.revealed,
      previousStability,
      updatedStability: update.stability,
      predicted,
      evaluation:
        input.selfScore === undefined ? input.result.method : "self-assessed",
      evidenceConfidence:
        input.selfScore === undefined ? input.result.evidenceConfidence : 0.3,
      duration: Math.max(0, input.duration),
      answer: input.answer.slice(0, 20_000),
    };
    if (input.voicePractice) {
      const session = ws.voiceSessions?.find(
        (s) => s.id === input.voicePractice!.sessionId,
      );
      if (!session || session.status !== "in-progress")
        throw new Error("This practice session is no longer active.");
      const previous = session.topics.find((t) => t.conceptId === concept.id);
      const topic: import("../../../shared/voice").VoicePracticeTopic = {
        conceptId: concept.id,
        label: input.voicePractice.topicLabel,
        question: input.question ?? "",
        answer: input.answer.slice(0, 20000),
        assessment:
          input.result as import("../../../shared/voice").VoiceAssessment,
        reviewId: input.id,
        attempts: (previous?.attempts ?? 0) + 1,
      };
      if (previous) session.topics[session.topics.indexOf(previous)] = topic;
      else session.topics.push(topic);
      session.updatedAt = at;
    }
    ws.reviews.push(event);
    concept.stability = update.stability;
    concept.initial = update.initial;
    concept.lastReviewed = at;
    concept.nextReview = nextReview(
      at,
      update.stability,
      update.initial,
      ws.preferences.target,
    );
    if (input.method !== "self-review") concept.confidence = score;
    return currentConcept(concept);
  });
}
export async function deleteConcept(id: string) {
  return mutate((ws) => {
    ws.concepts = ws.concepts.filter((c) => c.id !== id);
    ws.edges = ws.edges.filter((e) => e.source !== id && e.target !== id);
    ws.reviews = ws.reviews.filter((r) => r.conceptId !== id);
    ws.questions = ws.questions.map((q) =>
      q.conceptId === id ? { ...q, conceptId: null, confirmed: false } : q,
    );
    for (const c of ws.courses)
      c.conceptCount = ws.concepts.filter((n) => n.courseId === c.id).length;
    for (const c of ws.concepts)
      c.connectionCount = ws.edges.filter(
        (e) => e.source === c.id || e.target === c.id,
      ).length;
  });
}
/**
 * Removes a course and everything that belongs to it: its concepts, their links,
 * review history, quizzes and deferrals, the notes uploaded for it, past-paper
 * questions matched to it, voice practice, exams that covered only this course,
 * cross-course links and notifications that point at it.
 */
export async function deleteCourse(courseId: string) {
  const removed = await mutate((ws) => {
    if (!ws.courses.some((c) => c.id === courseId))
      throw new Error("Course not found in this workspace.");
    const ids = new Set(
      ws.concepts.filter((c) => c.courseId === courseId).map((c) => c.id),
    );
    // Notes uploaded for this course, unless another course still uses them.
    const courseSources = new Set([
      ...(ws.courseImports?.[courseId]?.sourceIds ?? []),
      ...ws.concepts.filter((c) => ids.has(c.id)).map((c) => c.sourceId),
    ]);
    ws.courses = ws.courses.filter((c) => c.id !== courseId);
    ws.concepts = ws.concepts.filter((c) => !ids.has(c.id));
    const stillUsed = new Set(ws.concepts.map((c) => c.sourceId));
    ws.sources = ws.sources.filter(
      (s) => !courseSources.has(s.id) || stillUsed.has(s.id),
    );
    ws.edges = ws.edges.filter((e) => !ids.has(e.source) && !ids.has(e.target));
    ws.reviews = ws.reviews.filter((r) => !ids.has(r.conceptId));
    ws.questions = ws.questions.filter(
      (q) => !q.conceptId || !ids.has(q.conceptId),
    );
    ws.crossCourseLinks = (ws.crossCourseLinks ?? [])
      .filter(
        (l) => l.sourceCourseId !== courseId && l.targetCourseId !== courseId,
      )
      .map((l) => ({
        ...l,
        sharedConceptIds: l.sharedConceptIds.filter((id) => !ids.has(id)),
      }));
    ws.exams = ws.exams
      .map((e) => ({
        ...e,
        courseIds: e.courseIds.filter((id) => id !== courseId),
      }))
      .filter((e) => e.courseIds.length);
    if (ws.voiceSessions)
      ws.voiceSessions = ws.voiceSessions.filter(
        (v) => v.courseId !== courseId,
      );
    for (const id of ids) {
      if (ws.quizzes) delete ws.quizzes[id];
      if (ws.deferrals) delete ws.deferrals[id];
    }
    if (ws.courseImports) delete ws.courseImports[courseId];
    const mentions = (text = "") =>
      text.includes(courseId) || [...ids].some((id) => text.includes(id));
    if (ws.notifications)
      ws.notifications = ws.notifications.filter(
        (n) => !mentions(n.key) && !mentions(n.href),
      );
    for (const c of ws.concepts)
      c.connectionCount = ws.edges.filter(
        (e) => e.source === c.id || e.target === c.id,
      ).length;
    return [...ids];
  });
  forgetExamPrepCourse(courseId, removed);
}
export async function resetDemo() {
  if (workspaceId() !== "sample")
    throw new Error("Reset applies only to the sample workspace.");
  return mutate((ws) => Object.assign(ws, seedWorkspace("sample")));
}
export async function deleteWorkspace() {
  if (USE_SUPABASE) return deleteCloudWorkspace(workspaceId());
  const id = workspaceId(),
    database = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction("workspaces", "readwrite");
    tx.objectStore("workspaces").delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
export async function deleteSource(sourceId: string) {
  return mutate((ws) => {
    if (!ws.sources.some((s) => s.id === sourceId))
      throw new Error("Source not found in this workspace.");
    const ids = new Set(
      ws.concepts.filter((c) => c.sourceId === sourceId).map((c) => c.id),
    );
    ws.sources = ws.sources.filter((s) => s.id !== sourceId);
    ws.concepts = ws.concepts.filter((c) => !ids.has(c.id));
    ws.reviews = ws.reviews.filter((r) => !ids.has(r.conceptId));
    ws.edges = ws.edges.filter((e) => !ids.has(e.source) && !ids.has(e.target));
    ws.questions = ws.questions.map((q) =>
      q.conceptId && ids.has(q.conceptId)
        ? { ...q, conceptId: null, confirmed: false }
        : q,
    );
    for (const c of ws.courses)
      c.conceptCount = ws.concepts.filter((n) => n.courseId === c.id).length;
    for (const c of ws.concepts)
      c.connectionCount = ws.edges.filter(
        (e) => e.source === c.id || e.target === c.id,
      ).length;
  });
}
