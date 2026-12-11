const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);

export function requiresHostedAuth() {
  return (
    process.env.AI_REQUIRE_AUTH === "true" ||
    !LOOPBACK.has(process.env.AI_HOST ?? "127.0.0.1")
  );
}

export function hostingSettings() {
  const host = process.env.AI_HOST ?? "127.0.0.1";
  const port = Number(process.env.PORT ?? process.env.AI_PORT ?? 4050);
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new Error("PORT must be a valid TCP port.");
  const configured = (process.env.APP_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!LOOPBACK.has(host) && !configured.length)
    throw new Error(
      "Set APP_ORIGINS to your frontend HTTPS origin before hosting the AI server.",
    );
  const origins = new Set(["http://localhost:5173", "http://127.0.0.1:5173"]);
  for (const value of configured) {
    const url = new URL(value);
    if (
      url.origin !== value ||
      (url.protocol !== "https:" && !LOOPBACK.has(url.hostname))
    )
      throw new Error(
        "APP_ORIGINS must contain exact HTTPS origins, without paths or trailing slashes.",
      );
    origins.add(url.origin);
  }
  return { host, port, origins };
}
