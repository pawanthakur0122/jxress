import { afterEach, describe, expect, it, vi } from "vitest";
import {
  VoiceService,
  assistantSchema,
  generateLearnPack,
  voiceTranscribeSchema,
} from "../../product/voice";
import {
  isAssistantReply,
  voicePracticeQuestion,
  voiceQuestion,
  voiceLanguage,
} from "../../../shared/voice";
import {
  detectLanguage,
  forgettingReport,
  isForgettingQuestion,
  reviewLinkFor,
} from "../../../frontend/src/lib/assistant";

afterEach(() => vi.unstubAllEnvs());

describe("Ask AI language support", () => {
  it("detects Kannada, Hindi, Nepali, Telugu and English questions", () => {
    expect(detectLanguage("ನಾನು ಯಾವ ಪರಿಕಲ್ಪನೆಗಳನ್ನು ಮರೆಯುತ್ತಿದ್ದೇನೆ?")).toBe("kn-IN");
    expect(detectLanguage("मैं कौन से टॉपिक भूल रहा हूँ?")).toBe("hi-IN");
    expect(detectLanguage("म कुन विषय बिर्सँदै छु?")).toBe("ne-NP");
    expect(detectLanguage("నేను ఏమి మర్చిపోతున్నాను?")).toBe("te-IN");
    expect(detectLanguage("What am I forgetting?")).toBe("en-IN");
  });
  it("recognises forgetting questions in every supported language", () => {
    for (const q of [
      "Tell me the concepts that I am about to forget",
      "What's fading in DBMS?",
      "Which are my weakest topics?",
      "मैं कौन से टॉपिक भूल रहा हूँ?",
      "mai kya bhool raha hu",
      "ನಾನು ಯಾವ ಪರಿಕಲ್ಪನೆಗಳನ್ನು ಮರೆಯುತ್ತಿದ್ದೇನೆ?",
      "म कुन विषय बिर्सँदै छु?",
    ])
      expect(isForgettingQuestion(q), q).toBe(true);
    for (const q of ["Compare TCP and UDP", "Explain database indexing"])
      expect(isForgettingQuestion(q), q).toBe(false);
  });
  it("supports Nepali in questions, schemas and settings mapping", () => {
    expect(voiceLanguage("ne-NP")).toBe("ne-NP");
    expect(voiceQuestion("Indexing", "ne-NP")).toContain("Indexing");
    expect(voicePracticeQuestion("Indexing", "exam", "ne-NP")).toContain("परीक्षा");
    expect(
      voiceTranscribeSchema.safeParse({
        consent: true,
        audio: "A".repeat(100),
        mimeType: "audio/wav",
        language: "ne-NP",
      }).success,
    ).toBe(true);
  });
});

describe("forgetting report", () => {
  const ws = {
    preferences: { target: 0.8 },
    courses: [
      { id: "db", name: "Database Management Systems" },
      { id: "net", name: "Computer Networks" },
    ],
    concepts: [
      { id: "a", courseId: "db", label: "Indexing", retention: 0.2 },
      { id: "b", courseId: "db", label: "ACID", retention: 0.6 },
      { id: "c", courseId: "net", label: "TCP", retention: 0.35 },
      { id: "d", courseId: "net", label: "UDP", retention: 0.95 },
    ],
  } as any;
  it("groups weak concepts by course across all categories, weakest first", () => {
    const report = forgettingReport(ws, "what am I forgetting");
    expect(report.groups.map((g) => g.courseId)).toEqual(["db", "net"]);
    expect(report.groups[0].concepts.map((c) => c.id)).toEqual(["a", "b"]);
    expect(report.groups.flatMap((g) => g.concepts).some((c) => c.id === "d")).toBe(false);
    expect(report.atRisk).toEqual(["a", "c"]);
  });
  it("narrows to a course named in the question", () => {
    const report = forgettingReport(ws, "What's fading in Computer Networks?");
    expect(report.groups.map((g) => g.courseId)).toEqual(["net"]);
  });
  it("links Review to exactly the studied concepts", () => {
    expect(reviewLinkFor(["a", "c"])).toBe(
      "/app/review?method=voice-recall&from=ask&concepts=a,c",
    );
  });
});

describe("assistant and learn endpoints", () => {
  it("validates requests and replies", () => {
    expect(
      assistantSchema.safeParse({ consent: true, question: "ನಮಸ್ಕಾರ ಸಹಾಯ" }).success,
    ).toBe(true);
    expect(assistantSchema.safeParse({ consent: false, question: "hi there" }).success).toBe(false);
    expect(
      isAssistantReply({ intent: "answer", language: "ne-NP", answer: "x", conceptIds: [] }),
    ).toBe(true);
    expect(
      isAssistantReply({ intent: "other", language: "en-IN", answer: "x", conceptIds: [] }),
    ).toBe(false);
    expect(
      isAssistantReply({ intent: "answer", language: "en-IN", answer: "x", conceptIds: [], basis: "general" }),
    ).toBe(true);
    expect(
      isAssistantReply({ intent: "answer", language: "en-IN", answer: "x", conceptIds: [], basis: "web" }),
    ).toBe(false);
  });
  it("fails closed without Gemini and has its own daily allowance", async () => {
    const assistant = vi.fn(async () => ({
      intent: "answer" as const,
      language: "kn-IN" as const,
      answer: "ಉತ್ತರ",
      conceptIds: [],
    }));
    const service = new VoiceService(
      vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), assistant,
    );
    const input = assistantSchema.parse({ consent: true, question: "Explain TCP" });
    await expect(service.ask("owner", input)).rejects.toMatchObject({ status: 503 });
    vi.stubEnv("AI_PROVIDER", "gemini");
    vi.stubEnv("GEMINI_API_KEY", "test-not-a-real-key");
    vi.stubEnv("GEMINI_MODEL", "test-text");
    vi.stubEnv("GEMINI_FREE_TIER_ACK", "true");
    vi.stubEnv("ASSISTANT_DAILY_LIMIT", "1");
    await service.ask("owner", input);
    await expect(service.ask("owner", input)).rejects.toMatchObject({ status: 429 });
    expect(typeof generateLearnPack).toBe("function");
  });
});
