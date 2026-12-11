import { beforeEach, describe, it, expect, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
class Storage {
  private map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}
const candidate = {
  title: "Transactions",
  description:
    "A transaction commits all changes atomically or rolls them back.",
  keyIdeas: [
    "A transaction commits all changes atomically or rolls them back.",
  ],
  excerpt: "A transaction commits all changes atomically or rolls them back.",
};
const source = {
  name: "Real notes.md",
  type: "text/markdown",
  text: "# Transactions\n" + candidate.description,
};
const result = {
  score: 1,
  covered: [candidate.description],
  missing: [],
  misconceptions: [],
  feedback: "Approximate match",
  followUp: "Give an example",
  method: "deterministic" as const,
  evidenceConfidence: 0.4,
};
beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("sessionStorage", new Storage());
  vi.stubGlobal("localStorage", new Storage());
  sessionStorage.setItem(
    "recall.device-session",
    JSON.stringify({ idToken: "device:personal-test" }),
  );
});
describe("atomic device workspace", () => {
  it("saves source provenance and keeps new understanding unknown", async () => {
    const store = await import("../../../frontend/src/local/store");
    await store.saveKnowledge("DBMS", source, [candidate]);
    const ws = await store.snapshot();
    expect(ws.sources[0].text).toBe(source.text);
    expect(ws.concepts[0].sourceId).toBe(ws.sources[0].id);
    expect(ws.concepts[0].confidence).toBeNull();
    expect(ws.reviews).toEqual([]);
  });
  it("aborts duplicate-only imports without leaving orphan sources", async () => {
    const store = await import("../../../frontend/src/local/store");
    const saved = await store.saveKnowledge("DBMS", source, [candidate]);
    await expect(
      store.saveKnowledge("DBMS", source, [candidate], saved.courseId),
    ).rejects.toThrow("already exist");
    const ws = await store.snapshot();
    expect(ws.sources.length).toBe(1);
    expect(ws.concepts.length).toBe(1);
  });
  it("rejects a course outside the active workspace", async () => {
    const store = await import("../../../frontend/src/local/store");
    await expect(
      store.saveKnowledge("Other", source, [candidate], "foreign-course"),
    ).rejects.toThrow("does not belong");
    expect((await store.snapshot()).sources).toHaveLength(0);
  });
  it("commits repeated concurrent review IDs only once", async () => {
    const store = await import("../../../frontend/src/local/store");
    const saved = await store.saveKnowledge("DBMS", source, [candidate]);
    const request = {
      id: "review-unique",
      conceptId: saved.concepts[0].id,
      method: "typed-recall" as const,
      result,
      answer: candidate.description,
      hints: 0,
      revealed: false,
      duration: 90,
    };
    await Promise.all([
      store.commitReview(request),
      store.commitReview(request),
    ]);
    const ws = await store.snapshot();
    expect(ws.reviews).toHaveLength(1);
    expect(ws.concepts[0].stability).toBe(5);
    expect(ws.concepts[0].confidence).toBe(1);
  });
  it("does not change memory when reading a concept", async () => {
    const store = await import("../../../frontend/src/local/store");
    await store.saveKnowledge("DBMS", source, [candidate]);
    await store.snapshot();
    await store.snapshot();
    const ws = await store.readWorkspace();
    expect(ws.reviews).toHaveLength(0);
    expect(ws.concepts[0].stability).toBe(2);
    expect(ws.concepts[0].confidence).toBeNull();
  });
  it("rejects reviews for another workspace without changing state", async () => {
    const store = await import("../../../frontend/src/local/store");
    await expect(
      store.commitReview({
        id: "unauthorized",
        conceptId: "foreign",
        method: "typed-recall",
        result,
        answer: "answer",
        hints: 0,
        revealed: false,
        duration: 5,
      }),
    ).rejects.toThrow("not found");
    expect((await store.snapshot()).reviews).toHaveLength(0);
  });
  it("keeps sample and personal material in separate IndexedDB documents", async () => {
    const store = await import("../../../frontend/src/local/store");
    await store.saveKnowledge("Private course", source, [candidate]);
    sessionStorage.setItem(
      "recall.device-session",
      JSON.stringify({ idToken: "device:sample" }),
    );
    const sample = await store.snapshot();
    expect(sample.courses).toHaveLength(4);
    expect(sample.concepts).toHaveLength(16);
    expect(sample.courses.some((c) => c.name === "Private course")).toBe(false);
    sessionStorage.setItem(
      "recall.device-session",
      JSON.stringify({ idToken: "device:personal-test" }),
    );
    expect((await store.snapshot()).concepts).toHaveLength(1);
  });
  it("deleting one concept removes its history and detaches its paper matches", async () => {
    const store = await import("../../../frontend/src/local/store");
    const saved = await store.saveKnowledge("DBMS", source, [candidate]);
    const cid = saved.concepts[0].id;
    await store.commitReview({
      id: "event",
      conceptId: cid,
      method: "typed-recall",
      result,
      answer: "response",
      hints: 0,
      revealed: false,
      duration: 8,
    });
    await store.mutate((w) =>
      w.questions.push({
        id: "q",
        text: "Question",
        conceptId: cid,
        confidence: 1,
        confirmed: true,
        year: 2025,
        marks: 5,
        source: "Paper",
      }),
    );
    await store.deleteConcept(cid);
    const ws = await store.snapshot();
    expect(ws.concepts).toHaveLength(0);
    expect(ws.reviews).toHaveLength(0);
    expect(ws.questions[0].conceptId).toBeNull();
  });
  it("disallows resetting a personal workspace", async () => {
    const store = await import("../../../frontend/src/local/store");
    await expect(store.resetDemo()).rejects.toThrow("sample");
  });
  it("deletes original sources and their dependent concepts only in the active workspace", async () => {
    const store = await import("../../../frontend/src/local/store");
    await store.saveKnowledge("DBMS", source, [candidate]);
    const before = await store.snapshot();
    await store.deleteSource(before.sources[0].id);
    const after = await store.snapshot();
    expect(after.sources).toHaveLength(0);
    expect(after.concepts).toHaveLength(0);
    expect(after.courses[0].conceptCount).toBe(0);
    await expect(store.deleteSource("foreign-source")).rejects.toThrow(
      "not found",
    );
  });
});
