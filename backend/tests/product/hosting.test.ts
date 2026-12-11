import { afterEach, describe, expect, it, vi } from "vitest";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { hostingSettings, requiresHostedAuth } from "../../product/hosting";
import { ownerOf } from "../../product/auth";
import type { IncomingMessage } from "node:http";
import { appPath, appUrl, aiUrl } from "../../../frontend/src/lib/urls";

afterEach(() => vi.unstubAllEnvs());
describe("hosted backend", () => {
  it("keeps project routes and Supabase callbacks under the Pages path while routing AI to its own origin", () => {
    vi.stubEnv("BASE_URL", "/jxress/");
    vi.stubEnv("VITE_AI_API_BASE_URL", "https://recall-ai.example/");
    vi.stubGlobal("window", {
      location: { origin: "https://pawanthakur0122.github.io" },
    });
    try {
      expect(appPath("/app/map")).toBe("/jxress/app/map");
      expect(appUrl("forgot?recovery=1")).toBe(
        "https://pawanthakur0122.github.io/jxress/forgot?recovery=1",
      );
      expect(aiUrl("/api/v1/voice/assistant")).toBe(
        "https://recall-ai.example/api/v1/voice/assistant",
      );
      vi.stubEnv("VITE_AI_API_BASE_URL", "");
      expect(aiUrl("/api/v1/voice/assistant")).toBe("/api/v1/voice/assistant");
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("uses the host PORT and exact frontend origins, requiring authentication on a public interface", async () => {
    vi.stubEnv("AI_HOST", "0.0.0.0");
    vi.stubEnv("PORT", "10000");
    vi.stubEnv("AI_REQUIRE_AUTH", "false");
    vi.stubEnv("APP_ORIGINS", "https://pawanthakur0122.github.io");
    expect(hostingSettings().port).toBe(10000);
    expect(
      hostingSettings().origins.has("https://pawanthakur0122.github.io"),
    ).toBe(true);
    expect(requiresHostedAuth()).toBe(true);
    await expect(
      ownerOf({
        headers: {
          "x-recall-workspace": "personal-11111111-1111-4111-8111-111111111111",
        },
      } as unknown as IncomingMessage),
    ).rejects.toMatchObject({ status: 401 });
    vi.stubEnv("APP_ORIGINS", "https://example.com/jxress/");
    expect(() => hostingSettings()).toThrow("exact HTTPS origins");
    vi.stubEnv("APP_ORIGINS", "");
    expect(() => hostingSettings()).toThrow("APP_ORIGINS");
  });

  it("serves health/CORS and rejects unauthenticated hosted AI requests through the actual server", async () => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "product-server.ts"],
      {
        cwd: fileURLToPath(new URL("../../", import.meta.url)),
        env: {
          ...process.env,
          AI_HOST: "0.0.0.0",
          PORT: "0",
          APP_ORIGINS: "https://pawanthakur0122.github.io",
          AI_REQUIRE_AUTH: "true",
          AI_PROVIDER: "deterministic",
          SUPABASE_URL: "",
          SUPABASE_PUBLISHABLE_KEY: "",
          VITE_SUPABASE_URL: "",
          VITE_SUPABASE_PUBLISHABLE_KEY: "",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    try {
      const port = await new Promise<number>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error("Server startup timeout")),
          10000,
        );
        child.once("error", reject);
        child.once("exit", () =>
          reject(new Error("Server exited before startup")),
        );
        child.stdout.on("data", (chunk) => {
          const match = /http:\/\/0\.0\.0\.0:(\d+)/.exec(chunk.toString());
          if (match) {
            clearTimeout(timer);
            resolve(Number(match[1]));
          }
        });
      });
      const base = `http://127.0.0.1:${port}`;
      expect(await (await fetch(base + "/health")).json()).toEqual({
        status: "ok",
      });
      const preflight = await fetch(base + "/api/v1/voice/assistant", {
        method: "OPTIONS",
        headers: { Origin: "https://pawanthakur0122.github.io" },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-origin")).toBe(
        "https://pawanthakur0122.github.io",
      );
      expect(
        (
          await fetch(base + "/health", {
            headers: { Origin: "https://other.example" },
          })
        ).status,
      ).toBe(403);
      for (const path of [
        "/api/v1/intelligence",
        "/api/v1/voice/assistant",
        "/api/v1/course-ingestions",
      ]) {
        const result = await fetch(base + path, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-ReCall-Workspace":
              "personal-11111111-1111-4111-8111-111111111111",
          },
          body: "{}",
        });
        expect(result.status).toBe(401);
      }
    } finally {
      child.kill("SIGTERM");
    }
  });
});
