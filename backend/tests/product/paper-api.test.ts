import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../frontend/src/auth", () => ({
  auth: { getIdToken: async () => "test-token" },
}));
vi.mock("../../../frontend/src/config", () => ({ USE_SUPABASE: true }));
vi.mock("../../../frontend/src/local/identity", () => ({
  workspaceId: () => "test",
}));
vi.mock("../../../frontend/src/lib/urls", () => ({
  aiUrl: (path: string) => path,
}));

import { analyzePaper } from "../../../frontend/src/voice/api";

const input = {
  name: "Exam paper",
  text: "Q1. Explain database indexing.",
  courses: [{ id: "db", name: "Databases" }],
  concepts: [],
};
afterEach(() => vi.unstubAllGlobals());

function respond(body: unknown, status: number) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
}
const analyze = () => analyzePaper(input, new AbortController().signal);

describe("question paper API failures", () => {
  it.each([
    { message: "Gemini quota reached." },
    { error: { code: "quota", message: "Gemini quota reached." } },
  ])("preserves the backend's error message: %j", async (body) => {
    respond(body, 429);
    await expect(analyze()).rejects.toThrow("Gemini quota reached.");
  });

  it("identifies a missing paper endpoint without blaming Voice Studio", async () => {
    respond({ error: "not_found" }, 404);
    await expect(analyze()).rejects.toThrow(
      "Question paper analysis is unavailable on this AI server. Update the deployed AI service and try again.",
    );
  });

  it("handles proxy errors with HTML instead of JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () => new Response("<html>Bad gateway</html>", { status: 502 }),
      ),
    );
    await expect(analyze()).rejects.toThrow(
      "Question paper analysis failed (HTTP 502)",
    );
  });

  it("handles a null error body", async () => {
    respond(null, 503);
    await expect(analyze()).rejects.toThrow(
      "Question paper analysis failed (HTTP 503)",
    );
  });

  it("returns a valid paper analysis after a successful upload", async () => {
    respond({ result: { concepts: [] } }, 200);
    await expect(analyze()).resolves.toEqual({ concepts: [] });
  });
});
