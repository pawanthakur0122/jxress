import { describe, it, expect } from "vitest";
import {
  ProviderService,
  requestSchema,
  validateOutput,
  LocalModelProvider,
  type AIProvider,
} from "../../product/providers";
const input = requestSchema.parse({
  task: "assessment",
  consent: true,
  title: "Indexing",
  text: "An index locates rows without scanning the table.",
  answer: "An index locates rows",
  ideas: ["An index locates rows without scanning the table."],
});
const signal = () => new AbortController().signal;
describe("bounded optional providers", () => {
  it("never calls an enhanced provider without consent", async () => {
    let calls = 0;
    const provider: AIProvider = {
      name: "gemini",
      run: async () => {
        calls++;
        return null;
      },
    };
    const output = await new ProviderService(provider).execute(
      { ...input, consent: false },
      signal(),
    );
    expect(calls).toBe(0);
    expect((output.result as { method: string }).method).toBe("deterministic");
  });
  it("rejects malformed model output and uses the transparent fallback", async () => {
    const service = new ProviderService({
      name: "gemini",
      run: async () => ({ score: 99 }),
    });
    const output = await service.execute(input, signal());
    expect((output.result as { method: string }).method).toBe("deterministic");
    expect(output.notice).toContain("unavailable");
  });
  it("does not retry a quota failure repeatedly", async () => {
    let calls = 0;
    const service = new ProviderService({
      name: "gemini",
      run: async () => {
        calls++;
        throw new Error("quota_exhausted");
      },
    });
    await service.execute(input, signal());
    await service.execute({ ...input, answer: "Different answer" }, signal());
    expect(calls).toBe(1);
  });
  it("deduplicates requests and caches validated results", async () => {
    let calls = 0;
    const result = {
      score: 0.5,
      covered: [],
      missing: ["idea"],
      misconceptions: [],
      feedback: "Check source",
      followUp: "Explain why",
      method: "gemini",
      evidenceConfidence: 0.6,
    };
    const service = new ProviderService({
      name: "gemini",
      run: async () => {
        calls++;
        await new Promise((r) => setTimeout(r, 5));
        return result;
      },
    });
    await Promise.all([
      service.execute(input, signal()),
      service.execute(input, signal()),
    ]);
    await service.execute(input, signal());
    expect(calls).toBe(1);
  });
  it("enforces the daily request cap without switching providers", async () => {
    let calls = 0;
    const service = new ProviderService(
      {
        name: "gemini",
        run: async () => {
          calls++;
          throw new Error("unavailable");
        },
      },
      1,
    );
    await service.execute(input, signal());
    await service.execute({ ...input, answer: "Other" }, signal());
    expect(calls).toBe(1);
  });
  it("rejects ungrounded extracted concepts", () => {
    const req = requestSchema.parse({
      task: "extraction",
      text: "An index helps find rows.",
    });
    expect(() =>
      validateOutput(req, [
        {
          title: "Unrelated",
          description: "Invented definition",
          keyIdeas: [],
          excerpt: "Not in source",
        },
      ]),
    ).toThrow();
  });
  it("rejects unknown concept IDs from a matcher", () => {
    const req = requestSchema.parse({
      task: "paper-matching",
      text: "Explain a transaction.",
    });
    expect(() =>
      validateOutput(req, [
        {
          id: "q",
          text: "question",
          conceptId: "other-user-concept",
          confidence: 0.9,
          confirmed: false,
          year: 2025,
          marks: 5,
          source: "Paper",
        },
      ]),
    ).toThrow();
  });
  it("rejects non-loopback local model URLs", () =>
    expect(
      () => new LocalModelProvider("model", "https://example.com"),
    ).toThrow());
  it("rejects canceled requests before provider use", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      new ProviderService().execute(input, controller.signal),
    ).rejects.toThrow();
  });
  it("rejects arbitrary extra executable fields", () =>
    expect(() =>
      requestSchema.parse({ ...input, command: "delete" }),
    ).toThrow());
});
