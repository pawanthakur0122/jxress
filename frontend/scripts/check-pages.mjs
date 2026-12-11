// Production smoke test using GitHub Pages' project path and real 404 fallback.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { chromium } from "playwright";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
process.env.VITE_BASE_PATH = "/jxress/";
process.env.VITE_APP_MODE = "local";
process.env.VITE_AI_API_BASE_URL = "https://recall-api.example";
await build({ logLevel: "warn" });
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  let file = resolve(
    root,
    "dist",
    "." + url.pathname.replace(/^\/jxress\//, "/"),
  );
  if (url.pathname === "/jxress/") file = resolve(root, "dist/index.html");
  try {
    if (
      !url.pathname.startsWith("/jxress/") ||
      !file.startsWith(resolve(root, "dist") + "/")
    )
      throw new Error("not found");
    const bytes = await readFile(file);
    res.writeHead(200, {
      "Content-Type": types[extname(file)] ?? "application/octet-stream",
    });
    res.end(bytes);
  } catch {
    res.writeHead(404, { "Content-Type": "text/html" });
    res.end(await readFile(resolve(root, "dist/404.html")));
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;
const base = origin + "/jxress";
const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  serviceWorkers: "allow",
});
const page = await context.newPage(),
  errors = [],
  badAssets = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("response", (r) => {
  if (/\.(js|css|woff2?|mjs)(\?|$)/.test(r.url()) && !r.ok())
    badAssets.push(r.url());
});
await context.route("**/*", (route) => {
  const url = new URL(route.request().url());
  if (["http:", "https:"].includes(url.protocol) && url.origin !== origin)
    return route.abort();
  return route.continue();
});
page.setDefaultTimeout(20000);
try {
  // First visit has no service worker. Test the actual 404 redirect + bootstrap restore.
  const direct = base + "/login?from=direct#fragment-preserved";
  await page.goto(direct);
  await page
    .getByRole("button", { name: "Continue on this device", exact: true })
    .waitFor();
  assert.equal(page.url(), direct);
  assert.equal(
    await page.locator('link[rel="manifest"]').getAttribute("href"),
    "/jxress/manifest.webmanifest",
  );
  const manifest = await (await fetch(base + "/manifest.webmanifest")).json();
  assert.equal(
    new URL(manifest.start_url, base + "/manifest.webmanifest").pathname,
    "/jxress/app/home",
  );
  assert.equal(
    new URL(manifest.scope, base + "/manifest.webmanifest").pathname,
    "/jxress/",
  );
  assert.equal((await fetch(base + "/voice-capture-worklet.js")).status, 200);
  await page
    .getByRole("button", { name: "Explore interactive demo", exact: true })
    .click();
  await page.waitForURL(base + "/app/home");
  await page.locator(".reference-review-row").first().waitFor();
  await page.getByRole("link", { name: "Knowledge Map", exact: true }).click();
  await page.locator(".graph-wrap canvas").waitFor();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await page.locator(".concept-row").first().waitFor();
  await page.reload();
  await page
    .getByRole("heading", { name: "Knowledge Map", exact: true })
    .waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  assert.equal(
    await page.evaluate(() => navigator.serviceWorker.controller.scriptURL),
    base + "/sw.js",
  );
  const urls = await page.evaluate(async () => {
    const names = (await caches.keys()).filter((n) =>
      n.startsWith("recall-shell-"),
    );
    return (
      await Promise.all(
        names.map(async (name) =>
          (await (await caches.open(name)).keys()).map((r) => r.url),
        ),
      )
    ).flat();
  });
  assert.ok(urls.length > 10);
  assert.ok(urls.every((url) => new URL(url).pathname.startsWith("/jxress/")));
  assert.ok(urls.includes(base + "/voice-capture-worklet.js"));
  await page.setViewportSize({ width: 390, height: 844 });
  await context.setOffline(true);
  await page.goto(base + "/app/library");
  await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  assert.deepEqual(badAssets, []);
  assert.deepEqual(errors, []);
  console.log(
    "PASS: GitHub Pages production assets, direct routes with query/fragment, navigation, reload, scoped manifest/service worker, worklet URL and offline workspace under /jxress/",
  );
} catch (error) {
  console.error("Pages browser errors:", errors);
  console.error((await page.locator("body").innerText()).slice(-3000));
  await page.screenshot({
    path: "/tmp/recall-pages-failure.png",
    fullPage: true,
  });
  throw error;
} finally {
  await browser.close();
  await new Promise((done) => server.close(done));
}
