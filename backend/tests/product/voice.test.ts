import { afterEach, describe, expect, it, vi } from "vitest";
import {
  VoiceService,
  voiceContextSchema,
  voiceSessionSchema,
  voiceEvaluationSchema,
  liveInstructions,
  validateConversationAssessment,
} from "../../product/voice";
import {
  isVoiceAssessment,
  voiceQuestion,
  voicePracticeQuestion,
  voiceAnswerIsCorrect,
  voiceSessionSummary,
  VOICE_CATEGORIES,
  voiceClosingQuestion,
  VOICE_LANGUAGES,
  type VoiceContext,
} from "../../../shared/voice";
import {
  pcm16,
  decodePcm16,
  bytesToBase64,
} from "../../../frontend/src/voice/audio";
const context: VoiceContext = {
  conceptId: "index",
  title: "Indexing",
  question: "Explain indexing",
  sourceText: "Indexes speed up lookup but add write overhead.",
  keyIdeas: ["Faster lookup", "Write overhead"],
  language: "en-IN",
};
const result = {
  method: "gemini" as const,
  score: 0.8,
  covered: ["Lookup"],
  missing: ["Writes"],
  misconceptions: [],
  feedback: "Good explanation",
  followUp: "What is the tradeoff?",
  evidenceConfidence: 0.9,
  assistanceUsed: false,
};
function configure() {
  vi.stubEnv("AI_PROVIDER", "gemini");
  vi.stubEnv("GEMINI_API_KEY", "test-not-a-real-key");
  vi.stubEnv("GEMINI_MODEL", "test-text");
  vi.stubEnv("GEMINI_LIVE_MODEL", "test-live");
  vi.stubEnv("GEMINI_FREE_TIER_ACK", "true");
}
afterEach(() => vi.unstubAllEnvs());
describe("voice session boundaries", () => {
  it("requires explicit consent, source context and supported language", () => {
    expect(
      voiceSessionSchema.safeParse({ consent: false, context }).success,
    ).toBe(false);
    expect(
      voiceContextSchema.safeParse({ ...context, language: "fr-FR" }).success,
    ).toBe(false);
    expect(
      voiceContextSchema.safeParse({
        ...context,
        sourceText: "a".repeat(12001),
      }).success,
    ).toBe(false);
    expect(
      voiceEvaluationSchema.safeParse({
        consent: true,
        context,
        transcript: "  ",
      }).success,
    ).toBe(false);
  });
  it.each(VOICE_LANGUAGES)(
    "accepts $name and provides a localized question and evaluation policy",
    (language) => {
      const value = { ...context, language: language.code };
      expect(
        voiceSessionSchema.safeParse({ consent: true, context: value }).success,
      ).toBe(true);
      expect(voiceQuestion("Indexing", language.code)).toContain("Indexing");
      expect(liveInstructions(value)).toContain(`Start in ${language.name}`);
      expect(liveInstructions(value)).toContain("Never judge accent");
    },
  );
  it("fails closed before contacting Gemini when disabled", async () => {
    configure();
    vi.stubEnv("GEMINI_FREE_TIER_ACK", "false");
    const token = vi.fn();
    await expect(
      new VoiceService(token).session("owner", context),
    ).rejects.toMatchObject({ status: 503 });
    expect(token).not.toHaveBeenCalled();
  });
  it("limits sessions per owner while keeping assessments separate", async () => {
    configure();
    vi.stubEnv("VOICE_DAILY_SESSION_LIMIT", "1");
    const token = vi.fn(async () => ({
      token: "auth_tokens/test",
      inputMode: "conversation" as const,
      model: "test-live",
      expiresAt: "soon",
      maxDurationSeconds: 300,
    }));
    const grade = vi.fn(async () => result);
    const service = new VoiceService(token, grade);
    await service.session("first", context);
    await expect(service.session("first", context)).rejects.toMatchObject({
      status: 429,
    });
    await service.session("second", context);
    expect(
      await service.evaluate("first", context, "Indexes accelerate lookup", []),
    ).toEqual(result);
    expect(grade).toHaveBeenCalledWith(
      context,
      "Indexes accelerate lookup",
      [],
    );
  });
  it("rejects invalid or fabricated assessment formats", () => {
    expect(isVoiceAssessment(result)).toBe(true);
    expect(isVoiceAssessment({ ...result, score: 2 })).toBe(false);
    expect(isVoiceAssessment({ ...result, assistanceUsed: undefined })).toBe(
      false,
    );
    expect(isVoiceAssessment({ ...result, method: "deterministic" })).toBe(
      false,
    );
  });
});
describe("Gemini PCM transport", () => {
  it("encodes clamped signed little-endian 16-bit audio and round trips", () => {
    const bytes = pcm16(new Float32Array([-2, -1, 0, 1, 2, NaN]));
    expect([...bytes]).toEqual([
      0, 128, 0, 128, 0, 0, 255, 127, 255, 127, 0, 0,
    ]);
    const decoded = decodePcm16(bytesToBase64(bytes));
    expect(decoded[0]).toBe(-1);
    expect(decoded[2]).toBe(0);
    expect(decoded[3]).toBeCloseTo(1, 3);
  });
  it("rejects truncated PCM frames", () => {
    expect(() => decodePcm16(btoa("x"))).toThrow("Invalid PCM");
  });
});

describe("guided voice practice", () => {
  it("only completes reliable, correct answers with full coverage", () => {
    expect(voiceAnswerIsCorrect({ ...result, score: 1, missing: [] })).toBe(
      true,
    );
    expect(voiceAnswerIsCorrect({ ...result, score: 1 })).toBe(false);
    expect(
      voiceAnswerIsCorrect({
        ...result,
        score: 1,
        missing: [],
        misconceptions: ["incorrect cause"],
      }),
    ).toBe(false);
    expect(
      voiceAnswerIsCorrect({
        ...result,
        score: 1,
        missing: [],
        evidenceConfidence: 0.4,
      }),
    ).toBe(false);
    expect(voiceAnswerIsCorrect({ ...result, score: 0.8, missing: [] })).toBe(
      false,
    );
  });
  it.each(VOICE_CATEGORIES)(
    "uses the selected $label style with the uploaded topic",
    (category) => {
      const question = voicePracticeQuestion(
        "Database indexing",
        category.id,
        "en-IN",
      );
      expect(question).toContain("Database indexing");
      expect(question).toContain(category.instruction);
    },
  );
  it("reports latest topic scores without weighting retries as extra topics", () => {
    const summary = voiceSessionSummary({
      id: "s",
      category: "exam",
      courseId: "db",
      courseName: "DB",
      startedAt: "now",
      updatedAt: "now",
      status: "in-progress",
      confusionChecked: false,
      selectedTopics: [
        { conceptId: "a", label: "A" },
        { conceptId: "b", label: "B" },
        { conceptId: "c", label: "C" },
      ],
      topics: [
        {
          conceptId: "a",
          label: "A",
          question: "q",
          answer: "a",
          assessment: { ...result, score: 1, missing: [] },
          attempts: 3,
          reviewId: "a",
        },
        {
          conceptId: "b",
          label: "B",
          question: "q",
          answer: "a",
          assessment: { ...result, score: 0.4 },
          attempts: 1,
          reviewId: "b",
        },
      ],
    });
    expect(summary).toEqual({
      score: 0.7,
      correct: 1,
      assessed: 2,
      planned: 3,
    });
  });
  it("localizes the closing question in every supported language", () => {
    for (const language of VOICE_LANGUAGES)
      expect(voiceClosingQuestion(language.code).length).toBeGreaterThan(20);
  });
  it("applies authentication configuration and assessment limits to closing replies", async () => {
    configure();
    vi.stubEnv("AI_DAILY_LIMIT", "1");
    const closer = vi.fn(async () => ({
      hasConfusion: false,
      reply: "Finished",
    }));
    const service = new VoiceService(vi.fn(), vi.fn(), closer);
    expect(await service.closing("owner", context, "No more doubts")).toEqual({
      hasConfusion: false,
      reply: "Finished",
    });
    await expect(service.closing("owner", context, "No")).rejects.toMatchObject(
      { status: 429 },
    );
    expect(closer).toHaveBeenCalledOnce();
  });
});

describe("final conversation assessment", () => {
  const source = { ...context, topics: [{ ...context }] };
  const transcript =
    "An index speeds up lookup, but needs storage and adds work to writes.";
  it("accepts selected topics backed by the learner's actual words", () => {
    const value = validateConversationAssessment(
      {
        feedback: "Good discussion",
        topics: [
          {
            conceptId: "index",
            answer: transcript,
            assessment: { ...result, assistanceUsed: true },
          },
        ],
      },
      source,
      transcript,
    );
    expect(value.topics[0].assessment.assistanceUsed).toBe(true);
  });
  it("rejects assistant-only evidence, invented topics, duplicate topics and invalid results", () => {
    const topic = {
      conceptId: "index",
      answer: transcript,
      assessment: result,
    };
    expect(() =>
      validateConversationAssessment(
        {
          feedback: "f",
          topics: [{ ...topic, answer: "Words said only by the assistant" }],
        },
        source,
        transcript,
      ),
    ).toThrow();
    expect(() =>
      validateConversationAssessment(
        { feedback: "f", topics: [{ ...topic, conceptId: "other" }] },
        source,
        transcript,
      ),
    ).toThrow();
    expect(() =>
      validateConversationAssessment(
        { feedback: "f", topics: [topic, topic] },
        source,
        transcript,
      ),
    ).toThrow();
    expect(() =>
      validateConversationAssessment(
        { feedback: "f", topics: [null] },
        source,
        transcript,
      ),
    ).toThrow();
  });
  it("does not fabricate zero scores for topics never attempted", () => {
    expect(
      validateConversationAssessment(
        { feedback: "Only asked for clarification", topics: [] },
        source,
        "What is an index?",
      ).topics,
    ).toEqual([]);
  });
  it("allows conversational replies and reserves formal scoring for Stop", () => {
    const prompt = liveInstructions(context);
    expect(prompt).toContain("answer it directly");
    expect(prompt).toContain("Do not keep repeating");
    expect(prompt).toContain("after Stop");
  });
  it("asks exam-paper questions word for word, first, only when the learner has them", () => {
    const topic = {
      conceptId: context.conceptId,
      title: context.title,
      question: "Explain B+ tree node splits with an example.",
      sourceText: context.sourceText,
      keyIdeas: context.keyIdeas,
      paperQuestions: [
        "Explain B+ tree node splits with an example.",
        "Why are B+ trees preferred for database indexes?",
      ],
    };
    const exam = { ...context, category: "exam" as const, topics: [topic] };
    expect(voiceContextSchema.safeParse(exam).success).toBe(true);
    const prompt = liveInstructions(exam);
    expect(prompt).toContain("EXAM PAPER QUESTIONS");
    expect(prompt).toContain("word for word");
    expect(prompt).toContain("Why are B+ trees preferred for database indexes?");
    // Other categories and topics without papers keep the original instructions.
    expect(liveInstructions(context)).not.toContain("EXAM PAPER QUESTIONS");
    const { paperQuestions: _, ...plain } = topic;
    expect(
      liveInstructions({ ...context, category: "exam", topics: [plain] }),
    ).not.toContain("EXAM PAPER QUESTIONS");
    // Bounded: at most six questions per topic, each at most 1000 characters, no blanks.
    for (const paperQuestions of [
      Array.from({ length: 7 }, (_, i) => `Question ${i}?`),
      ["x".repeat(1001)],
      ["   "],
    ])
      expect(
        voiceContextSchema.safeParse({
          ...exam,
          topics: [{ ...topic, paperQuestions }],
        }).success,
      ).toBe(false);
  });
});
