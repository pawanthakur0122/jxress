import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { generateContent } = vi.hoisted(() => ({ generateContent: vi.fn() }));
vi.mock("@google/genai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@google/genai")>()),
  GoogleGenAI: class {
    models = { generateContent };
  },
}));

beforeEach(() => {
  vi.resetModules();
  generateContent.mockReset();
  vi.stubEnv("GEMINI_API_KEY", "test-only-never-send");
  vi.stubEnv("GEMINI_MODEL", "gemini-3.5-flash-lite");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const input = {
  consent: true as const,
  audio: "A".repeat(64),
  mimeType: "audio/wav" as const,
  language: "en-IN" as const,
  keyTerms: [],
};
const ok = { text: '{"transcript":"An index finds rows.","clarity":"clear"}' };
const models = () =>
  generateContent.mock.calls.map((call) => call[0].model as string);

describe("speech-to-text model", () => {
  it("uses the fast transcription model, not GEMINI_MODEL, by default", async () => {
    generateContent.mockResolvedValue(ok);
    const { transcribeAudio, DEFAULT_TRANSCRIBE_MODEL } =
      await import("../../product/voice");
    expect((await transcribeAudio(input)).transcript).toBe(
      "An index finds rows.",
    );
    expect(models()).toEqual([DEFAULT_TRANSCRIBE_MODEL]);
  });

  it("honours GEMINI_TRANSCRIBE_MODEL", async () => {
    vi.stubEnv("GEMINI_TRANSCRIBE_MODEL", "gemini-custom-stt");
    generateContent.mockResolvedValue(ok);
    const { transcribeAudio } = await import("../../product/voice");
    await transcribeAudio(input);
    expect(models()).toEqual(["gemini-custom-stt"]);
  });

  it("falls back to GEMINI_MODEL when the transcription model is unavailable", async () => {
    generateContent
      .mockRejectedValueOnce(
        Object.assign(new Error("model not found"), { status: 404 }),
      )
      .mockResolvedValue(ok);
    const { transcribeAudio, DEFAULT_TRANSCRIBE_MODEL } =
      await import("../../product/voice");
    expect((await transcribeAudio(input)).clarity).toBe("clear");
    expect(models()).toEqual([
      DEFAULT_TRANSCRIBE_MODEL,
      "gemini-3.5-flash-lite",
    ]);
  });

  it("does not switch models for other failures such as quota limits", async () => {
    generateContent.mockRejectedValue(
      Object.assign(new Error("quota"), { status: 429 }),
    );
    const { transcribeAudio, DEFAULT_TRANSCRIBE_MODEL } =
      await import("../../product/voice");
    await expect(transcribeAudio(input)).rejects.toMatchObject({
      code: "gemini_quota_exhausted",
    });
    expect(new Set(models())).toEqual(new Set([DEFAULT_TRANSCRIBE_MODEL]));
  });
});
