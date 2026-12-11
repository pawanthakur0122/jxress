import { useCallback, useEffect, useState } from "react";
import { estimate, adapt, nextReview, MEMORY } from "../../../shared/memory";
import type { Assessment, Candidate } from "../../../shared/intelligence";
import { normalize } from "../../../shared/intelligence";
import { workspaceId } from "./identity";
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
export async function snapshot(): Promise<Workspace> {
  const ws = await readWorkspace();
  return { ...ws, concepts: ws.concepts.map((c) => currentConcept(c)) };
}
export function useWorkspace() {
  const [data, setData] = useState<Workspace | null>(null),
    [error, setError] = useState("");
  const reload = useCallback(() => {
    void snapshot()
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    reload();
    window.addEventListener(CHANGE, reload);
    const timer = setInterval(reload, 60_000);
    return () => {
      clearInterval(timer);
      window.removeEventListener(CHANGE, reload);
    };
  }, [reload]);
  return { data, error, reload };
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
export async function resetDemo() {
  if (workspaceId() !== "sample")
    throw new Error("Reset applies only to the sample workspace.");
  return mutate((ws) => Object.assign(ws, seedWorkspace("sample")));
}
export async function deleteWorkspace() {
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
