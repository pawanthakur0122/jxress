// Isolated browser checks. Never touches the developer's open browser profile or :5173 server.
import { createServer, build, preview } from "vite";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const mode = process.argv[2] ?? "product";
process.env.VITE_APP_MODE =
  mode === "supabase" ? "supabase" : mode === "legacy" ? "demo" : "local";
if (mode === "supabase") {
  process.env.VITE_SUPABASE_URL = "https://recall-test.supabase.co";
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_only";
}
const port =
  mode === "voice-live"
    ? 5185
    : mode === "supabase"
    ? 5183
    : mode === "accessibility"
      ? 5184
    : mode === "legacy"
      ? 5181
      : mode === "offline"
        ? 5182
        : 5180;
let server, child;
const close = async () => {
  child?.kill("SIGTERM");
  if (server) {
    if ("close" in server) await server.close();
    else await new Promise((resolve) => server.httpServer.close(resolve));
  }
};
process.on("SIGINT", () => void close().then(() => process.exit(130)));
process.on("SIGTERM", () => void close().then(() => process.exit(143)));
try {
  if (mode === "offline") {
    await build();
    server = await preview({
      preview: { host: "127.0.0.1", port, strictPort: true },
    });
  } else {
    server = await createServer({
      server: { host: "127.0.0.1", port, strictPort: true, open: false },
    });
    await server.listen();
  }
  const scripts =
    mode === "voice-live"
      ? ["e2e-voice-live.mjs"]
      : mode === "supabase"
      ? ["e2e-supabase.mjs"]
      : mode === "accessibility"
        ? ["e2e-accessibility.mjs"]
      : mode === "legacy"
        ? ["e2e-demo.mjs"]
        : mode === "offline"
          ? ["e2e-offline.mjs"]
          : [
              "e2e-product.mjs",
              "e2e-voice.mjs",
              "e2e-ask.mjs",
              "e2e-paper.mjs",
              "e2e-course-remove.mjs",
              "e2e-study-controls.mjs",
              "e2e-progress.mjs",
              "e2e-ingest.mjs",
              "e2e-accessibility.mjs",
            ];
  for (const script of scripts)
    await new Promise((resolve, reject) => {
      child = spawn(process.execPath, [resolvePath(script)], {
        cwd: root,
        stdio: "inherit",
        env: { ...process.env, BASE_URL: `http://127.0.0.1:${port}` },
      });
      child.on("error", reject);
      child.on("exit", (code) => {
        child = null;
        if (code === 0) resolve();
        else reject(new Error(`${script} failed (${code}).`));
      });
    });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await close();
}
function resolvePath(name) {
  return resolve(root, "scripts", name);
}
