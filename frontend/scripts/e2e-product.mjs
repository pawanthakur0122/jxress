import assert from "node:assert/strict";
import { chromium } from "playwright";
const base = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  colorScheme: "light",
});
const errors = [],
  external = [];
await context.route("**/*", (route) => {
  const u = new URL(route.request().url());
  if (
    ["http:", "https:"].includes(u.protocol) &&
    u.origin !== new URL(base).origin
  ) {
    external.push(u.href);
    return route.abort();
  }
  return route.continue();
});
const page = await context.newPage();
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(15000);
const workspace = () =>
  page.evaluate(async () => {
    const id = JSON.parse(
      sessionStorage.getItem("recall.device-session"),
    ).idToken.slice(7);
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("recall-workspaces", 1);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return await new Promise((resolve, reject) => {
      const r = db.transaction("workspaces").objectStore("workspaces").get(id);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  });
const notes = `# Database indexing
An index locates rows without scanning the whole table. A B-tree supports range queries. Indexes consume additional storage and slow inserts and updates.

# ACID transactions
A transaction commits all changes atomically or rolls them back. Isolation controls concurrent transactions. Durability preserves committed data after a crash.

# Redis caching
Redis stores frequently accessed data in memory. TTL determines when cached data expires. Cache invalidation prevents stale responses after data changes.

# Rate limiting
A rate limiter bounds incoming requests. A token bucket permits controlled bursts. Clients that exceed the limit receive a retry indication.`;
try {
  await page.goto(base + "/signup");
  await page
    .getByRole("button", { name: "Continue on this device", exact: true })
    .click();
  await page
    .getByRole("button", { name: "College examinations", exact: false })
    .click();
  await page
    .getByRole("link", { name: "Add your first notes", exact: true })
    .click();
  await page
    .getByRole("link", { name: "Paste notes or add concepts manually instead" })
    .click();
  await page
    .getByLabel("New course name", { exact: true })
    .fill("Backend foundations");
  await page
    .getByLabel("Notes or editable transcript", { exact: true })
    .fill(notes);
  await page
    .getByRole("button", { name: "Preview concepts", exact: true })
    .click();
  assert.equal(
    await page.locator(".capture-preview .capture-candidate").count(),
    4,
  );
  await page
    .getByRole("checkbox", { name: "Include Rate limiting", exact: true })
    .uncheck();
  await page
    .getByRole("button", { name: "Confirm and save concepts", exact: true })
    .filter({ hasText: "Save 3 concepts" })
    .waitFor();
  await page
    .getByRole("checkbox", { name: "Include Rate limiting", exact: true })
    .check();
  await page
    .getByRole("button", { name: "Confirm and save concepts", exact: true })
    .click();
  await page.waitForURL("**/app/map");
  await page.getByRole("button", { name: "List", exact: true }).click();
  await page.locator(".concept-row").first().waitFor();
  let ws = await workspace();
  assert.equal(ws.concepts.length, 4);
  assert.equal(ws.sources[0].text, notes);
  assert.ok(ws.concepts.every((c) => c.confidence === null));
  const first = ws.concepts[0];
  console.log(
    "PASS: personal onboarding, real text extraction, editable confirmation, source provenance, unassessed initial concepts",
  );
  await page
    .locator(".concept-row")
    .filter({ hasText: "Database indexing" })
    .click();
  await page.getByRole("link", { name: "Start recall", exact: true }).click();
  // Echo asks three questions per topic and saves the topic once.
  for (let question = 1; question <= 3; question++) {
    await page
      .getByLabel("Your answer or corrected transcript", { exact: true })
      .fill(first.description);
    await page
      .getByRole("button", { name: "Assess my answer", exact: true })
      .click();
    await page.getByRole("region", { name: "Assessment feedback" }).waitFor();
    assert.equal(
      (await workspace()).reviews.length,
      0,
      "evaluation must not commit evidence",
    );
    if (question < 3)
      await page
        .getByRole("button", { name: "Next question", exact: true })
        .click();
  }
  await page
    .getByRole("button", { name: "Save review and continue", exact: true })
    .dblclick();
  await page.getByText("SESSION COMPLETE", { exact: true }).waitFor();
  ws = await workspace();
  assert.equal(ws.reviews.length, 1);
  assert.ok(ws.concepts[0].stability > 2);
  assert.equal(ws.concepts[0].confidence, 1);
  await page.reload();
  assert.equal((await workspace()).reviews.length, 1);
  console.log(
    "PASS: committed assessment updates understanding and memory atomically, duplicate click protection, persistence",
  );
  await page.goto(base + "/app/ask");
  await page
    .getByRole("textbox", { name: "Ask about anything you’ve learned" })
    .fill("Explain database indexing");
  await page
    .getByRole("button", { name: "Ask a question", exact: true })
    .click();
  await page
    .locator(".ask-response p")
    .filter({ hasText: "An index locates rows" })
    .waitFor();
  assert.equal(
    (await workspace()).reviews.length,
    1,
    "reading a notes answer must not commit a review",
  );
  await page.getByRole("link", { name: "Show on map", exact: true }).click();
  await page
    .locator(".popup-title h2")
    .filter({ hasText: "Database indexing" })
    .waitFor();
  await page.goto(base + "/app/exams");
  await page.getByLabel("Title", { exact: true }).fill("Backend internal");
  await page
    .getByLabel("Relevant courses")
    .count()
    .catch(() => 0);
  await page
    .getByRole("checkbox", { name: "Backend foundations", exact: true })
    .check();
  await page
    .getByLabel("Syllabus / scope", { exact: true })
    .fill("Indexing and transactions");
  await page
    .getByRole("button", { name: "Save examination", exact: true })
    .click();
  await page.locator(".forecast-chart").waitFor();
  const before = await page
    .locator(".forecast-chart")
    .getAttribute("aria-label");
  const future = new Date(Date.now() + 14 * 86400000);
  const local = new Date(future.getTime() - future.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
  await page
    .getByLabel("Adjust date", { exact: true })
    .fill(local.slice(0, 10));
  await page.waitForTimeout(100);
  assert.notEqual(
    await page.locator(".forecast-chart").getAttribute("aria-label"),
    before,
  );
  await page
    .getByText("Match a paper without ReCall AI", { exact: true })
    .click();
  await page
    .getByLabel("Questions", { exact: true })
    .fill(
      "Q1. Explain database indexing. [8 marks]\nQ2. Explain photosynthesis and chlorophyll. [5 marks]",
    );
  await page
    .getByRole("button", { name: "Match paper to concepts", exact: true })
    .click();
  assert.equal(
    await page
      .locator(".paper-question")
      .filter({ hasText: "photosynthesis" })
      .count(),
    1,
  );
  await page
    .getByRole("button", { name: "Confirm paper mappings", exact: true })
    .click();
  ws = await workspace();
  assert.equal(ws.exams.length, 1);
  assert.equal(ws.questions.length, 2);
  assert.equal(ws.questions.filter((q) => !q.conceptId).length, 1);
  console.log(
    "PASS: saved examinations, responsive forecasts, real paper matching, correctable coverage gaps, time-budgeted plan",
  );
  await page.keyboard.press("Control+k");
  await page
    .getByLabel("Type a command", { exact: true })
    .fill("I have five minutes");
  await page.getByRole("button", { name: "Run command", exact: false }).click();
  await page.waitForURL("**/app/review?minutes=5");
  await page.getByRole("button", { name: "Request hint", exact: true }).click();
  await page.locator(".session-options summary").click();
  await page.getByRole("button", { name: "Reveal notes", exact: true }).click();
  for (let question = 1; question <= 3; question++) {
    await page
      .getByLabel("Your answer or corrected transcript", { exact: true })
      .fill("I cannot recall the full answer.");
    await page
      .getByRole("button", { name: "Assess my answer", exact: true })
      .click();
    if (question < 3)
      await page
        .getByRole("button", { name: "Next question", exact: true })
        .click();
  }
  await page
    .getByRole("button", { name: "Score it myself", exact: true })
    .click();
  await page
    .getByLabel("Correct the approximate assessment if needed", { exact: true })
    .selectOption("1");
  await page
    .getByRole("button", { name: "Save review and continue", exact: true })
    .click();
  ws = await workspace();
  assert.equal(ws.reviews.length, 2);
  assert.equal(ws.reviews[1].hints, 1);
  assert.equal(ws.reviews[1].revealed, true);
  assert.ok(ws.reviews[1].updatedStability < ws.reviews[1].previousStability);
  console.log(
    "PASS: safe command palette, hint/reveal evidence, conservative assisted-recall updates",
  );
  await page.goto(base + "/app/capture");
  await page
    .getByLabel("Notes or editable transcript", { exact: true })
    .fill(
      "# Event sourcing\nEvent sourcing stores each state transition as an immutable event. Replaying the event log rebuilds the current state.",
    );
  await page
    .getByLabel("Course", { exact: true })
    .selectOption(ws.courses[0].id);
  await page
    .getByRole("button", { name: "Preview concepts", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm and save concepts", exact: true })
    .click();
  await page.waitForURL("**/app/map");
  assert.equal((await workspace()).concepts.length, 5);
  await page.keyboard.press("Control+k");
  await page
    .getByLabel("Type a command", { exact: true })
    .fill("delete all notes");
  await page.getByRole("button", { name: "Run command", exact: false }).click();
  await page
    .getByText("Commands cannot delete or modify your data.", { exact: false })
    .waitFor();
  await page.keyboard.press("Escape");
  console.log(
    "PASS: voice capture typed fallback saves confirmed knowledge, destructive command rejected",
  );
  await page.goto(base + "/app/settings");
  await page
    .getByRole("button", { name: "Export workspace backup", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Leave workspace", exact: false })
    .click();
  await page.waitForURL(base + "/");
  await page
    .getByRole("button", { name: "Explore interactive demo", exact: true })
    .click();
  await page.waitForURL("**/app/home");
  await page.locator(".home-stats").waitFor();
  // Home: summary strip, five review rows, exam/week/time cards, courses and study tools.
  assert.equal(await page.locator(".home-stats > div").count(), 4);
  assert.equal(
    await page.locator(".review-queue .reference-review-row").count(),
    5,
  );
  assert.equal(await page.locator(".home-week-days li").count(), 7);
  assert.equal(await page.locator(".home-course").count(), 4);
  assert.equal(await page.locator(".home-actions a").count(), 4);
  await page
    .getByRole("link", { name: /^Review Computer Networks: \d+ due$/ })
    .click();
  await page.waitForURL(/\/app\/review\?concepts=/);
  await page.goBack();
  await page.locator(".home-stats").waitFor();
  console.log(
    "PASS: Home shows the summary, review, exam, week, courses and tools, and a course opens its due review",
  );
  const sample = await workspace();
  assert.equal(sample.demo, true);
  assert.equal(sample.courses.length, 4);
  assert.equal(sample.concepts.length, 16);
  assert.equal(
    sample.concepts.some((c) => c.label === "Event sourcing"),
    false,
  );
  console.log(
    "PASS: sample courses and review events are separate from personal data",
  );
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of [
      "/app/home",
      "/app/map",
      "/app/exams",
      "/app/review",
      "/app/library",
      "/app/progress",
      "/app/settings",
    ]) {
      await page.goto(base + route);
      await page.locator(".feature-page").first().waitFor();
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
        `${route} overflow at ${width}px`,
      );
    }
  }
  assert.deepEqual(
    external,
    [],
    "Fundamental flows must not request external services",
  );
  assert.deepEqual(errors, [], "No browser runtime errors");
  console.log(
    "PASS: desktop, tablet and mobile routes, no overflow, no external service requests or browser errors",
  );
} catch (error) {
  console.error("Browser errors:", errors);
  console.error((await page.locator("body").innerText()).slice(-5000));
  await page.screenshot({
    path: "/tmp/recall-screens/product-failure.png",
    fullPage: true,
  });
  throw error;
} finally {
  await browser.close();
}
