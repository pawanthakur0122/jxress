import assert from "node:assert/strict";
import { chromium } from "playwright";
const base = process.env.BASE_URL ?? "http://127.0.0.1:5182";
const browser = await chromium.launch();
const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  }),
  page = await context.newPage();
page.setDefaultTimeout(20000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("requestfailed", (r) =>
  errors.push(r.url() + " " + r.failure()?.errorText),
);
try {
  await page.goto(base + "/login");
  await page
    .getByRole("button", { name: "Explore interactive demo", exact: true })
    .click();
  await page.waitForURL("**/app/home");
  await page.locator(".reference-review-row").first().waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const names = await page.evaluate(() => caches.keys());
  assert.ok(names.some((n) => n.startsWith("recall-shell-")));
  await context.setOffline(true);
  await page.reload();
  await page.locator(".reference-review-row").first().waitFor();
  await page.getByText("Offline · saved locally", { exact: true }).waitFor();
  await page.goto(base + "/app/review?minutes=5");
  for (let question = 1; question <= 3; question++) {
    await page
      .getByLabel("Your answer or corrected transcript", { exact: true })
      .fill(
        "I can explain a few key ideas from the source, but need further practice.",
      );
    await page
      .getByRole("button", { name: "Assess my answer", exact: true })
      .click();
    if (question < 3)
      await page
        .getByRole("button", { name: "Next question", exact: true })
        .click();
  }
  await page
    .getByRole("button", { name: "Save review and continue", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      document.body.innerText.includes("SESSION COMPLETE") ||
      document.querySelector("textarea")?.value === "",
  );
  await page.goto(base + "/app/progress");
  await page.locator(".progress-history summary").click();
  await page
    .locator(".progress-history")
    .getByText("voice-recall", { exact: false })
    .first()
    .waitFor();
  await page.goto(base + "/app/notes");
  await page
    .getByLabel("New course name", { exact: true })
    .fill("Offline course");
  await page
    .getByLabel("Notes or editable transcript", { exact: true })
    .fill(
      "# Offline indexing\nAn index helps locate rows without scanning every row. Indexes need extra storage and maintenance during writes.",
    );
  await page
    .getByRole("button", { name: "Preview concepts", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm and save concepts", exact: true })
    .click();
  await page.waitForURL("**/app/map");
  await page.getByRole("button", { name: "List", exact: true }).click();
  await page
    .locator(".concept-row")
    .filter({ hasText: "Offline indexing" })
    .waitFor();
  await page.reload();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await page
    .locator(".concept-row")
    .filter({ hasText: "Offline indexing" })
    .waitFor();
  const cachedUrls = await page.evaluate(async () => {
    const names = await caches.keys();
    return (
      await Promise.all(
        names.map(async (n) =>
          (await (await caches.open(n)).keys()).map((r) => r.url),
        ),
      )
    ).flat();
  });
  assert.ok(cachedUrls.every((u) => !new URL(u).pathname.startsWith("/api/")));
  console.log(
    "PASS: production service worker, offline reload, offline assessment commit, offline concept import, persistent notes, static-only cache",
  );
} catch (error) {
  console.error(
    "Offline page",
    page.url(),
    await page.locator("body").innerText(),
    errors,
  );
  console.error(
    "Cache files",
    await page.evaluate(async () => {
      const keys = await caches.keys();
      return Promise.all(
        keys.map(async (k) => [
          k,
          (await (await caches.open(k)).keys()).map(
            (r) => new URL(r.url).pathname,
          ),
        ]),
      );
    }),
  );
  throw error;
} finally {
  await browser.close();
}
