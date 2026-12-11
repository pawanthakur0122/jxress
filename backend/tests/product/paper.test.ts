import { afterEach, describe, expect, it, vi } from "vitest";
import { paperSchema, repairPaperAnalysis } from "../../product/paper";
import { VoiceService } from "../../product/voice";
import { isPaperAnalysis } from "../../../shared/paper";

afterEach(() => vi.unstubAllEnvs());

const learner = {
  courses: [
    { id: "db", name: "Database Management Systems" },
    { id: "net", name: "Computer Networks" },
  ],
  concepts: [
    { id: "idx", title: "Database indexing", courseId: "db" },
    { id: "tcp", title: "TCP reliability", courseId: "net" },
  ],
};

describe("exam paper requests", () => {
  it("needs consent, courses and either text or a PDF", () => {
    const base = { consent: true, name: "2024 paper", ...learner };
    expect(
      paperSchema.safeParse({ ...base, text: "Q1. Explain indexing. [5]" })
        .success,
    ).toBe(true);
    expect(
      paperSchema.safeParse({ ...base, pdf: "JVBERi0xLjQK" }).success,
    ).toBe(true);
    expect(paperSchema.safeParse({ ...base, text: "short" }).success).toBe(
      false,
    );
    expect(
      paperSchema.safeParse({
        ...base,
        consent: false,
        text: "Q1. Explain indexing.",
      }).success,
    ).toBe(false);
    expect(
      paperSchema.safeParse({
        ...base,
        courses: [],
        text: "Q1. Explain indexing.",
      }).success,
    ).toBe(false);
    expect(paperSchema.safeParse({ ...base, pdf: "not base64!" }).success).toBe(
      false,
    );
  });
});

describe("paper analysis repair", () => {
  it("keeps known ids, uses the matched concept's course and drops the rest", () => {
    const result = repairPaperAnalysis(
      {
        concepts: [
          {
            title: "Indexes",
            matchId: "idx",
            courseId: "net",
            description: "B-tree lookups.",
            keyIdeas: ["B-tree"],
            questions: [{ text: "Explain indexing.", marks: 5 }],
          },
          {
            title: "Normalization",
            matchId: "made-up",
            courseId: "db",
            description: "Removing redundancy.",
            keyIdeas: [],
            questions: [{ text: "Explain 3NF.", marks: "8" }],
          },
          {
            title: "Quantum tunnelling",
            matchId: null,
            courseId: "physics",
            description: "x",
            keyIdeas: [],
            questions: [{ text: "Describe tunnelling.", marks: null }],
          },
          // Duplicate of an earlier concept and a concept without questions are dropped.
          {
            title: "Indexing again",
            matchId: "idx",
            questions: [{ text: "Q" }],
          },
          {
            title: "No questions",
            matchId: null,
            courseId: "db",
            questions: [],
          },
        ],
      },
      learner,
    );
    expect(isPaperAnalysis(result)).toBe(true);
    expect(
      result.concepts.map((c) => [c.title, c.matchId, c.courseId]),
    ).toEqual([
      ["Database indexing", "idx", "db"],
      ["Normalization", null, "db"],
      ["Quantum tunnelling", null, null],
    ]);
    expect(result.concepts[1].questions[0].marks).toBe(8);
  });
  it("returns no concepts for an unusable reply instead of inventing them", () => {
    expect(repairPaperAnalysis({ nonsense: true }, learner)).toEqual({
      concepts: [],
    });
  });
});

describe("paper endpoint service", () => {
  it("fails closed without Gemini and has its own daily allowance", async () => {
    const reader = vi.fn(async () => ({ concepts: [] }));
    const service = new VoiceService(
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      reader,
    );
    const input = paperSchema.parse({
      consent: true,
      name: "paper",
      text: "Q1. Explain database indexing. [5 marks]",
      ...learner,
    });
    await expect(service.paper("owner", input)).rejects.toMatchObject({
      status: 503,
    });
    vi.stubEnv("AI_PROVIDER", "gemini");
    vi.stubEnv("GEMINI_API_KEY", "test-not-a-real-key");
    vi.stubEnv("GEMINI_MODEL", "test-text");
    vi.stubEnv("GEMINI_FREE_TIER_ACK", "true");
    vi.stubEnv("PAPER_DAILY_LIMIT", "1");
    await service.paper("owner", input);
    expect(reader).toHaveBeenCalledOnce();
    await expect(service.paper("owner", input)).rejects.toMatchObject({
      status: 429,
    });
  });
});
