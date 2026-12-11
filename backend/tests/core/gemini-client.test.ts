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
  vi.spyOn(Math, "random").mockReturnValue(0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function run() {
  const { generateJson, Type } = await import("../../lambda/lib/gemini/client");
  return generateJson({
    name: "test",
    system: "Return JSON",
    prompt: "test",
    schema: { type: Type.OBJECT },
    validate: (raw) => raw,
  });
}

describe("Gemini model compatibility and failure reporting", () => {
  it("omits the unsupported numeric thinking budget on Gemini 3 models", async () => {
    generateContent.mockResolvedValue({ text: '{"ok":true}' });
    expect(await run()).toEqual({ ok: true });
    expect(
      generateContent.mock.calls[0][0].config.thinkingConfig,
    ).toBeUndefined();
  });
  it("keeps the numeric budget for Gemini 2.5", async () => {
    vi.stubEnv("GEMINI_MODEL", "gemini-2.5-flash-lite");
    generateContent.mockResolvedValue({ text: '{"ok":true}' });
    await run();
    expect(generateContent.mock.calls[0][0].config.thinkingConfig).toEqual({
      thinkingBudget: 0,
    });
  });
  it.each([
    [404, "gemini_model_unavailable"],
    [401, "gemini_access_denied"],
    [403, "gemini_access_denied"],
    [429, "gemini_quota_exhausted"],
    [400, "gemini_request_rejected"],
  ])(
    "reports HTTP %i without calling it a timeout or repeating the request",
    async (status, code) => {
      generateContent.mockRejectedValue(
        Object.assign(new Error("private upstream payload"), { status }),
      );
      try {
        await run();
        throw new Error("Expected rejection");
      } catch (error) {
        expect(error).toMatchObject({ code });
        expect((error as Error).message).not.toMatch(
          /private upstream|did not respond in time/,
        );
      }
      expect(generateContent).toHaveBeenCalledOnce();
    },
  );
  it("distinguishes actual timeouts from other upstream failures", async () => {
    generateContent.mockRejectedValue(
      Object.assign(new Error("timed out"), { name: "TimeoutError" }),
    );
    await expect(run()).rejects.toMatchObject({
      status: 504,
      code: "gemini_timeout",
    });
    expect(generateContent).toHaveBeenCalledTimes(3);
  });
  it("retries malformed JSON once and then reports invalid output", async () => {
    generateContent.mockResolvedValue({ text: "invalid JSON" });
    await expect(run()).rejects.toMatchObject({
      code: "gemini_invalid_output",
    });
    expect(generateContent).toHaveBeenCalledTimes(2);
  });
  it("recovers from a temporary upstream failure", async () => {
    generateContent
      .mockRejectedValueOnce(
        Object.assign(new Error("unavailable"), { status: 503 }),
      )
      .mockResolvedValueOnce({ text: '{"ok":true}' });
    expect(await run()).toEqual({ ok: true });
  });
  it("waits with exponential backoff for repeated 503 errors", async () => {
    const { generateJson, Type } =
      await import("../../lambda/lib/gemini/client");
    vi.useFakeTimers();
    generateContent
      .mockRejectedValueOnce(Object.assign(new Error("busy"), { status: 503 }))
      .mockRejectedValueOnce(Object.assign(new Error("busy"), { status: 503 }))
      .mockResolvedValueOnce({ text: '{"ok":true}' });
    const result = generateJson({
      name: "backoff",
      system: "JSON",
      prompt: "test",
      schema: { type: Type.OBJECT },
      validate: (raw) => raw,
    });
    const check = expect(result).resolves.toEqual({ ok: true });
    await vi.advanceTimersByTimeAsync(999);
    expect(generateContent).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(generateContent).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1999);
    expect(generateContent).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(generateContent).toHaveBeenCalledTimes(3);
    await check;
  });
  it("stops retries when the shared budget cannot accommodate another attempt", async () => {
    const { generateJson, Type } =
      await import("../../lambda/lib/gemini/client");
    generateContent.mockRejectedValue(
      Object.assign(new Error("busy"), { status: 503 }),
    );
    await expect(
      generateJson({
        name: "budget",
        system: "JSON",
        prompt: "test",
        budgetMs: 1000,
        schema: { type: Type.OBJECT },
        validate: (raw) => raw,
      }),
    ).rejects.toMatchObject({ code: "gemini_unavailable" });
    expect(generateContent).toHaveBeenCalledOnce();
  });
});
