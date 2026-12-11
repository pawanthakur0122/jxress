import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import {
  processCourse,
  CourseIngestionJobs,
  ingestionConfiguration,
  ingestionSchema,
} from "../../product/course-ingestion";
import { repairExtraction } from "../../lambda/lib/gemini/extract";
import { applyImportedGraph } from "../../../frontend/src/local/courseGraph";
import { emptyWorkspace } from "../../../frontend/src/local/seed";
import type {
  CourseIngestionInput,
  CourseIngestionResult,
} from "../../../shared/courseIngestion";

const courseId = "11111111-1111-4111-8111-111111111111";
const notes =
  "Database indexing locates rows without scanning a full table. B-tree indexes keep keys sorted for range queries. Query optimization selects an efficient execution plan. Indexes use storage and add work to inserts and updates. ";
const graph = repairExtraction({
  concepts: [
    {
      key: "indexing",
      label: "Database Indexing",
      summary: "Indexes locate rows without a full scan.",
    },
    {
      key: "btree",
      label: "B-tree Indexes",
      summary: "B-trees keep keys sorted.",
      parentKey: "indexing",
    },
    {
      key: "optimization",
      label: "Query Optimization",
      summary: "An optimizer selects a query plan.",
    },
  ],
  dependencies: [
    { from: "indexing", to: "optimization", type: "prerequisite" },
    { from: "btree", to: "indexing", type: "related" },
  ],
});
const input = (): CourseIngestionInput => ({
  courseId,
  name: "Databases",
  sources: [{ name: "notes.txt", text: notes }],
  otherCourses: [
    {
      id: "old",
      name: "Algorithms",
      concepts: [{ id: "old-tree", label: "Trees", summary: "Tree search." }],
    },
  ],
});
function steps() {
  return {
    extractConcepts: vi.fn(async () => graph),
    tagSkills: vi.fn(async () => ({
      industrySkills: [
        "SQL",
        "Query Optimization",
        "Index Design",
        "Data Modeling",
      ],
      skillsSummary: "Database skills.",
    })),
    compareCourses: vi.fn(async () => [
      {
        sourceCourseId: courseId,
        targetCourseId: "old",
        sharedConceptIds: ["btree", "old-tree"],
        description: "Ordered tree search.",
      },
    ]),
  };
}
beforeEach(() => {
  vi.stubEnv("AI_PROVIDER", "gemini");
  vi.stubEnv("GEMINI_API_KEY", "test-only");
  vi.stubEnv("GEMINI_MODEL", "test-model");
  vi.stubEnv("GEMINI_FREE_TIER_ACK", "true");
  vi.stubEnv("INGEST_TEXT_PROVIDER", "browser");
});
afterEach(() => vi.unstubAllEnvs());

describe("Synapse processing orchestration", () => {
  it("combines sources in order, reuses extraction and tags only top-level labels", async () => {
    const calls = steps();
    const progress: string[] = [];
    const request = input();
    request.sources.push({ name: "more.md", text: " More notes. " });
    const result = await processCourse(request, (s) => progress.push(s), calls);
    expect(calls.extractConcepts).toHaveBeenCalledWith(
      notes.trim() + "\n\nMore notes.",
      "Databases",
    );
    expect(calls.tagSkills).toHaveBeenCalledWith("Databases", [
      "Database Indexing",
      "Query Optimization",
    ]);
    expect(calls.compareCourses).toHaveBeenCalledOnce();
    expect(result.concepts).toEqual(graph.concepts);
    expect(result.dependencies).toHaveLength(1); // The parent pair was removed by upstream repair.
    expect(result.links).toHaveLength(1);
    expect(progress).toHaveLength(2);
  });
  it("rejects short documents before making any model call", async () => {
    const calls = steps();
    const request = input();
    request.sources[0].text = "Too short";
    await expect(processCourse(request, () => {}, calls)).rejects.toThrow(
      "enough readable text",
    );
    expect(calls.extractConcepts).not.toHaveBeenCalled();
  });
  it("uses the inherited Textract reader in parallel with the original 100-second per-file deadline", async () => {
    const request = input();
    request.sources = [
      {
        name: "notes.pdf",
        type: "application/pdf",
        text: "",
        s3Key: "uploads/owner/notes/test.pdf",
      },
      {
        name: "extra.txt",
        type: "text/plain",
        text: "",
        s3Key: "uploads/owner/notes/extra.txt",
      },
    ];
    const reader = vi.fn(async () => notes);
    const calls = { ...steps(), extractText: reader };
    const result = await processCourse(request, () => {}, calls);
    expect(reader).toHaveBeenCalledTimes(2);
    expect(reader).toHaveBeenCalledWith(
      "uploads/owner/notes/test.pdf",
      "application/pdf",
      { deadlineMs: 100000 },
    );
    expect(calls.extractConcepts).toHaveBeenCalledWith(
      notes.trim() + "\n\n" + notes.trim(),
      "Databases",
    );
    expect(result.extractedSources).toHaveLength(2);
  });
  it("rejects another user's S3 keys before starting an AWS ingestion", () => {
    vi.stubEnv("INGEST_TEXT_PROVIDER", "textract");
    vi.stubEnv("UPLOADS_BUCKET", "test-bucket");
    const request = input();
    request.sources[0].s3Key = "uploads/other/notes/test.pdf";
    const calls = steps();
    expect(() =>
      new CourseIngestionJobs(calls).start("owner", request),
    ).toThrow("not valid for this account");
    expect(calls.extractConcepts).not.toHaveBeenCalled();
  });
  it("preserves a valid graph if optional skills/comparisons fail", async () => {
    const calls = steps();
    calls.tagSkills.mockRejectedValueOnce(new Error("quota"));
    calls.compareCourses.mockRejectedValueOnce(new Error("timeout"));
    const result = await processCourse(input(), () => {}, calls);
    expect(result.concepts).toHaveLength(3);
    expect(result.warnings).toHaveLength(2);
    expect(result.industrySkills).toEqual([]);
  });
  it("records the upstream 60,000-character extraction cutoff", async () => {
    const request = input();
    request.sources[0].text = notes.repeat(400);
    const result = await processCourse(request, () => {}, steps());
    expect(result.usedChars).toBe(60000);
    expect(result.sourceChars).toBeGreaterThan(60000);
  });
  it("skips optional work once the upstream 240-second cutoff is reached", async () => {
    const calls = steps();
    let time = 0;
    const result = await processCourse(
      input(),
      () => {},
      calls,
      () => {
        time += 241000;
        return time;
      },
    );
    expect(calls.tagSkills).not.toHaveBeenCalled();
    expect(calls.compareCourses).not.toHaveBeenCalled();
    expect(result.warnings[0]).toMatch(/time budget/);
  });
  it("requires configured Gemini and validates the request bounds", () => {
    vi.stubEnv("GEMINI_FREE_TIER_ACK", "false");
    expect(ingestionConfiguration().ready).toBe(false);
    expect(() =>
      new CourseIngestionJobs(steps()).start("owner", input()),
    ).toThrow("not enabled");
    expect(
      ingestionSchema.safeParse({
        ...input(),
        sources: Array(6).fill(input().sources[0]),
      }).success,
    ).toBe(false);
  });
  it("isolates jobs by owner and deduplicates a repeated start", async () => {
    const calls = steps();
    const jobs = new CourseIngestionJobs(calls);
    const first = jobs.start("owner-a", input());
    expect(jobs.start("owner-a", input()).id).toBe(first.id);
    expect(() => jobs.get("owner-b", first.id)).toThrow("not found");
    await vi.waitFor(() =>
      expect(jobs.get("owner-a", first.id).status).toBe("ready"),
    );
    expect(calls.extractConcepts).toHaveBeenCalledOnce();
  });
});

describe("Saving the imported graph", () => {
  it("saves hierarchy, dependencies, source provenance, skills and cross-course connectivity without inventing review evidence", async () => {
    const ws = emptyWorkspace("owner");
    const result: CourseIngestionResult = await processCourse(
      input(),
      () => {},
      steps(),
    );
    ws.courses.push({
      id: courseId,
      name: "Databases",
      status: "processing",
      semester: "1st",
      conceptCount: 0,
      error: null,
      createdAt: new Date().toISOString(),
      industrySkills: [],
      skillsSummary: "",
    });
    ws.sources.push({
      id: "source",
      name: "notes.txt",
      text: notes,
      type: "text/plain",
      createdAt: new Date().toISOString(),
    });
    ws.courseImports = { [courseId]: { sourceIds: ["source"], jobId: "job" } };
    ws.concepts.push({
      id: "old-tree",
      courseId: "old",
      label: "Trees",
      description: "Trees",
      keyIdeas: [],
      sourceId: "old-source",
      excerpt: "Trees",
      initial: 1,
      createdAt: "",
      nextReview: "",
      lastReviewed: "",
      stability: 2,
      retention: 1,
      confidence: null,
      confidenceSource: null,
      connectionCount: 0,
    });
    applyImportedGraph(ws, courseId, result);
    expect(ws.courses[0].status).toBe("ready");
    expect(ws.courses[0].semester).toBe("1st");
    expect(ws.courses[0].industrySkills).toHaveLength(4);
    expect(ws.edges.map((e) => e.relationType).sort()).toEqual([
      "cross-course",
      "prerequisite",
      "subconcept",
    ]);
    const child = ws.concepts.find((c) => c.label === "B-tree Indexes")!;
    expect(ws.edges.find((e) => e.relationType === "subconcept")).toMatchObject(
      { source: child.id, target: child.parentId },
    );
    expect(child.connectionCount).toBe(2);
    expect(child.confidence).toBeNull();
    expect(child.stability).toBe(2);
    expect(child.sourceId).toBe("source");
    expect(ws.reviews).toHaveLength(0);
    applyImportedGraph(ws, courseId, result);
    expect(ws.concepts).toHaveLength(4);
    expect(ws.edges).toHaveLength(3);
  });
});
