// Local by default; hosted deployments use explicit origins and Supabase authentication.
import { createServer } from "node:http";
import { configuredService, requestSchema } from "./product/providers";
import { handleCourseRoutes } from "./product/course-routes";
import { handleVoiceRoutes } from "./product/voice-routes";
import { ownerOf } from "./product/auth";
import { hostingSettings, requiresHostedAuth } from "./product/hosting";
import { HttpError } from "./lambda/lib/http";
const service = configuredService();
const { host, port, origins } = hostingSettings();
const server = createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (origin && !origins.has(origin)) {
    res.writeHead(403);
    res.end();
    return;
  }
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...(origin
      ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" }
      : {}),
  };
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      ...headers,
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers":
        "Content-Type,Authorization,X-ReCall-Workspace",
    });
    res.end();
    return;
  }
  if (req.url === "/health" && req.method === "GET") {
    res.writeHead(200, headers);
    res.end(JSON.stringify({ status: "ok" }));
    return;
  }
  if (await handleCourseRoutes(req, res, headers)) return;
  if (await handleVoiceRoutes(req, res, headers)) return;
  if (req.url !== "/api/v1/intelligence" || req.method !== "POST") {
    res.writeHead(404, headers);
    res.end(JSON.stringify({ error: "not_found" }));
    return;
  }
  if (requiresHostedAuth()) {
    try {
      await ownerOf(req);
    } catch (error) {
      res.writeHead(error instanceof HttpError ? error.status : 401, headers);
      res.end(
        JSON.stringify({
          error: "unauthorized",
          message: "Sign in before using hosted AI features.",
        }),
      );
      return;
    }
  }
  if (!req.headers["content-type"]?.startsWith("application/json")) {
    res.writeHead(415, headers);
    res.end(JSON.stringify({ error: "json_required" }));
    return;
  }
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });
  try {
    let bytes = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > 256_000) {
        res.writeHead(413, headers);
        res.end(JSON.stringify({ error: "request_too_large" }));
        return;
      }
      chunks.push(chunk);
    }
    const parsed = requestSchema.safeParse(
      JSON.parse(Buffer.concat(chunks).toString()),
    );
    if (!parsed.success) {
      res.writeHead(400, headers);
      res.end(JSON.stringify({ error: "invalid_request" }));
      return;
    }
    const result = await service.execute(parsed.data, controller.signal);
    if (!controller.signal.aborted) {
      res.writeHead(200, headers);
      res.end(JSON.stringify(result));
    }
  } catch {
    if (!res.writableEnded) {
      res.writeHead(400, headers);
      res.end(JSON.stringify({ error: "request_failed" }));
    }
  }
});
server.requestTimeout = 15_000;
server.headersTimeout = 10_000;
server.listen(port, host, () =>
  console.log(
    `ReCall optional intelligence adapter at http://${host}:${(server.address() as { port: number }).port}. External AI is disabled unless explicitly configured.`,
  ),
);
