import { afterEach, describe, expect, it, vi } from "vitest";
import {
  VoiceService,
  repairQuiz,
  repairStudyPack,
  voiceStudySchema,
  voiceTranscribeSchema,
} from "../../product/voice";
import {
  VOICE_MAX_AUDIO_BASE64,
  VOICE_MAX_RECORDING_SECONDS,
  isReviewQuiz,
  isVoiceAssessment,
  isVoiceStudyPack,
  isVoiceTranscription,
  voiceRecallPassed,
  type VoiceContext,
} from "../../../shared/voice";
import {
  bytesToBase64,
  downsample,
  encodeWav,
} from "../../../frontend/src/voice/audio";

const context: VoiceContext = {
  conceptId: "index",
  title: "Indexing",
  question: "Explain indexing",
  sourceText: "Indexes speed up lookup but add write overhead.",
  keyIdeas: ["Faster lookup", "Write overhead"],
  language: "en-IN",
};
const gap = {
  score: 0.3,
  covered: ["Faster lookup"],
  missing: ["Write overhead"],
  misconceptions: ["Indexes make writes faster"],
};
const explanation =
  "## Why indexes cost writes\nEvery insert or update must also update each index on the table, so heavy indexing slows writes even as it speeds lookups. For example, a table with five indexes does six writes per insert.";
function configureText() {
  vi.stubEnv("AI_PROVIDER", "gemini");
  vi.stubEnv("GEMINI_API_KEY", "test-not-a-real-key");
  vi.stubEnv("GEMINI_MODEL", "test-text");
  vi.stubEnv("GEMINI_FREE_TIER_ACK", "true");
}
afterEach(() => vi.unstubAllEnvs());

describe("recall accuracy threshold", () => {
  it("is lenient: the core idea passes and misconceptions alone do not fail", () => {
    const base = { score: 0.6, evidenceConfidence: 0.5 };
    expect(voiceRecallPassed(base)).toBe(true);
    expect(voiceRecallPassed({ ...base, score: 0.55 })).toBe(false);
    expect(voiceRecallPassed({ ...base, evidenceConfidence: 0.3 })).toBe(false);
  });
  it("accepts an optional bounded correct answer on assessments", () => {
    const assessment = {
      method: "gemini",
      score: 0.3,
      covered: [],
      missing: ["Write overhead"],
      misconceptions: [],
      feedback: "Good start.",
      followUp: "What do indexes cost?",
      evidenceConfidence: 0.9,
      assistanceUsed: false,
    };
    expect(isVoiceAssessment(assessment)).toBe(true);
    expect(
      isVoiceAssessment({ ...assessment, correctAnswer: "Indexes speed reads." }),
    ).toBe(true);
    expect(isVoiceAssessment({ ...assessment, correctAnswer: 5 })).toBe(false);
    expect(
      isVoiceAssessment({ ...assessment, correctAnswer: "x".repeat(4001) }),
    ).toBe(false);
  });
});

describe("Gemini transcription requests", () => {
  const audio = bytesToBase64(
    encodeWav(new Float32Array(16000).fill(0.1), 16000),
  );
  it("requires consent, WAV audio, a supported language and bounded size", () => {
    const ok = {
      consent: true,
      audio,
      mimeType: "audio/wav",
      language: "hi-IN",
    };
    expect(voiceTranscribeSchema.safeParse(ok).success).toBe(true);
    for (const bad of [
      { ...ok, consent: false },
      { ...ok, mimeType: "video/mp4" },
      { ...ok, language: "fr-FR" },
      { ...ok, audio: "not base64!!".repeat(20) },
      { ...ok, audio: "A".repeat(VOICE_MAX_AUDIO_BASE64 + 4) },
      { ...ok, extra: true },
    ])
      expect(voiceTranscribeSchema.safeParse(bad).success).toBe(false);
  });
  it("fits a full-length recording within the size limit", () => {
    const full = bytesToBase64(
      encodeWav(new Float32Array(VOICE_MAX_RECORDING_SECONDS * 16000), 16000),
    );
    expect(full.length).toBeLessThanOrEqual(VOICE_MAX_AUDIO_BASE64);
  });
  it("writes a valid mono 16-bit WAV header and downsamples to 16 kHz", () => {
    const wav = encodeWav(new Float32Array([0, 0.5, -0.5]), 16000);
    const view = new DataView(wav.buffer);
    expect(new TextDecoder().decode(wav.slice(0, 4))).toBe("RIFF");
    expect(new TextDecoder().decode(wav.slice(8, 12))).toBe("WAVE");
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint32(40, true)).toBe(6);
    expect(downsample(new Float32Array(48000), 48000).length).toBe(16000);
    expect(downsample(new Float32Array(100), 16000).length).toBe(100);
  });
  it("accepts only bounded transcripts with a known clarity", () => {
    expect(isVoiceTranscription({ transcript: "hi", clarity: "clear" })).toBe(
      true,
    );
    expect(isVoiceTranscription({ transcript: "hi", clarity: "great" })).toBe(
      false,
    );
  });
  it("fails closed without Gemini and limits transcriptions separately", async () => {
    const transcriber = vi.fn(async () => ({
      transcript: "An index speeds lookups",
      clarity: "clear" as const,
    }));
    const service = new VoiceService(
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      transcriber,
    );
    const input = voiceTranscribeSchema.parse({
      consent: true,
      audio,
      mimeType: "audio/wav",
      language: "en-IN",
    });
    await expect(service.transcribe("owner", input)).rejects.toMatchObject({
      status: 503,
    });
    configureText();
    vi.stubEnv("VOICE_DAILY_TRANSCRIBE_LIMIT", "2");
    await service.transcribe("owner", input);
    await service.transcribe("owner", input);
    await expect(service.transcribe("owner", input)).rejects.toMatchObject({
      status: 429,
    });
    expect(transcriber).toHaveBeenCalledTimes(2);
  });
});

describe("restudy material", () => {
  it("validates the request boundary", () => {
    expect(
      voiceStudySchema.safeParse({
        consent: true,
        context,
        answer: "Indexes speed lookups",
        assessment: gap,
      }).success,
    ).toBe(true);
    expect(
      voiceStudySchema.safeParse({
        consent: true,
        context,
        assessment: { ...gap, score: 2 },
      }).success,
    ).toBe(false);
  });
  it("builds search links itself and never trusts model URLs", () => {
    const pack = repairStudyPack(
      {
        summary: "Writes get slower, not faster.",
        explanation,
        focusPoints: ["Indexes slow writes"],
        corrections: ["Not faster writes — every index must also be updated"],
        practiceQuestions: ["Why do indexes slow inserts?"],
        resources: [
          {
            title: "Index write cost",
            type: "video",
            searchQuery: "database index write overhead",
          },
          {
            title: "Sneaky",
            type: "article",
            searchQuery: "https://evil.example/phish",
          },
          { title: "Bad type", type: "podcast", searchQuery: "x" },
        ],
      },
      context,
    );
    expect(isVoiceStudyPack(pack)).toBe(true);
    expect(pack.conceptId).toBe("index");
    expect(pack.resources.some((r) => r.url.includes("evil"))).toBe(false);
    expect(pack.resources[0].url).toBe(
      "https://www.youtube.com/results?search_query=database%20index%20write%20overhead",
    );
    // Fallback suggestions top the list up to three.
    expect(pack.resources.length).toBeGreaterThanOrEqual(3);
  });
  it("rejects thin explanations and client-side checks reject foreign links", () => {
    expect(() => repairStudyPack({ explanation: "Too short" }, context)).toThrow();
    const pack = repairStudyPack({ explanation }, context);
    expect(
      isVoiceStudyPack({
        ...pack,
        resources: [
          { title: "x", type: "video", url: "https://evil.example/watch" },
        ],
      }),
    ).toBe(false);
  });
  it("uses the assessment allowance and needs only the text model", async () => {
    configureText();
    vi.stubEnv("AI_DAILY_LIMIT", "1");
    const studier = vi.fn(async () => repairStudyPack({ explanation }, context));
    const service = new VoiceService(
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      studier,
    );
    await service.study("owner", context, "answer", gap);
    await expect(
      service.study("owner", context, "answer", gap),
    ).rejects.toMatchObject({ status: 429 });
    expect(studier).toHaveBeenCalledWith(context, "answer", gap);
  });
});

describe("Review quiz generation", () => {
  const q = (prompt: string, correctIndex = 0) => ({
    prompt,
    options: ["Right", "Wrong A", "Wrong B", "Wrong C"],
    correctIndex,
    explanation: "Because the notes say so.",
  });
  it("keeps the correct answer when shuffling options", () => {
    let seed = 0.37;
    const random = () => (seed = (seed * 9301 + 49297) % 233280 / 233280);
    const quiz = repairQuiz(
      { questions: [q("One?"), q("Two?"), q("Three?"), q("Four?")] },
      random,
    );
    expect(isReviewQuiz(quiz)).toBe(true);
    for (const item of quiz) expect(item.options[item.correctIndex]).toBe("Right");
  });
  it("needs at least three distinct, well-formed questions", () => {
    expect(() =>
      repairQuiz({ questions: [q("One?"), q("One?"), q("Two?")] }),
    ).toThrow();
    expect(() =>
      repairQuiz({
        questions: [
          q("One?"),
          q("Two?"),
          { ...q("Three?"), options: ["A", "A", "B", "C"] },
          { ...q("Four?"), correctIndex: 7 },
        ],
      }),
    ).toThrow();
    expect(
      repairQuiz({
        questions: Array.from({ length: 8 }, (_, i) => q(`Question ${i}?`)),
      }),
    ).toHaveLength(5);
  });
  it("uses the review allowance and needs only the text model", async () => {
    configureText();
    vi.stubEnv("VOICE_DAILY_REVIEW_LIMIT", "1");
    const writer = vi.fn(async () =>
      repairQuiz({ questions: [q("One?"), q("Two?"), q("Three?")] }),
    );
    const service = new VoiceService(
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      writer,
    );
    expect(await service.quiz("owner", context)).toHaveLength(3);
    await expect(service.quiz("owner", context)).rejects.toMatchObject({
      status: 429,
    });
  });
});
