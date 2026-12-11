import assert from "node:assert/strict";
import { chromium } from "playwright";
const base = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    colorScheme: "light",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/login");
  await page
    .getByRole("button", { name: "Explore interactive demo", exact: true })
    .click();
  await page.waitForURL("**/app/home");
  await page.goto(base + "/app/exams");
  // Add a second question to one paper to prove the entire paper is removed.
  const { paper, otherIds, removedIds } = await page.evaluate(async () => {
    const { mutate } = await import("/src/local/store.ts");
    return mutate((workspace) => {
      const first = workspace.questions[0];
      workspace.questions.push({
        ...first,
        id: crypto.randomUUID(),
        text: "Another question from the same paper.",
      });
      return {
        paper: first.source,
        removedIds: workspace.questions
          .filter((q) => q.source === first.source)
          .map((q) => q.id),
        otherIds: workspace.questions
          .filter((q) => q.source !== first.source)
          .map((q) => q.id),
      };
    });
  });
  assert.ok(removedIds.length >= 2);
  const deletePaper = page.getByRole("button", {
    name: "Delete paper: " + paper,
    exact: true,
  });
  const paperSection = page
    .locator(".saved-paper")
    .filter({ has: deletePaper });
  await paperSection.locator("summary").evaluate((el) => {
    el.parentElement.open = true;
  });
  await deletePaper.click();
  await page
    .getByRole("status")
    .filter({ hasText: "and all its questions were deleted." })
    .waitFor();
  assert.equal(await paperSection.count(), 0);
  await page.reload();
  await page.getByRole("heading", { name: "Saved exam questions" }).waitFor();
  const remainingIds = await page.evaluate(async () => {
    const { mutate } = await import("/src/local/store.ts");
    return mutate((workspace) => workspace.questions.map((q) => q.id));
  });
  assert.deepEqual(
    remainingIds,
    otherIds,
    "all selected paper questions deleted; other papers preserved after reload",
  );
  assert.equal(await page.locator(".exam-side").count(), 0);
  console.log(
    "PASS: whole paper deletion persists and other papers are preserved",
  );
  const toggle = page
    .locator(".sidebar-theme")
    .getByRole("switch", { name: "Dark mode" });
  assert.equal(await toggle.getAttribute("aria-checked"), "false");
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-checked"), "true");
  await page.reload();
  await toggle.waitFor();
  assert.equal(
    await toggle.getAttribute("aria-checked"),
    "true",
    "theme persists",
  );
  await page.goto(base + "/app/review");
  const modes = page.getByRole("group", { name: "Review method" });
  await modes.waitFor();
  const echo = modes.getByRole("button", { name: "Echo", exact: true });
  const quiz = modes.getByRole("button", { name: "Quiz", exact: true });
  await quiz.click();
  assert.equal(await quiz.getAttribute("aria-pressed"), "true");
  await page.getByRole("radio").first().check();
  await echo.click();
  assert.equal(await echo.getAttribute("aria-pressed"), "true");
  assert.equal(
    await page
      .getByRole("textbox", { name: "Your answer or corrected transcript" })
      .inputValue(),
    "",
    "switching mode clears the previous answer",
  );
  await page.screenshot({
    path: "/tmp/recall-review-dark-controls.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok((await echo.isVisible()) && (await quiz.isVisible()));
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "mobile page fits",
  );
  await page.screenshot({
    path: "/tmp/recall-review-mobile-controls.png",
    fullPage: true,
  });
  assert.deepEqual(errors, []);
  console.log(
    "PASS: Echo/Quiz buttons, persistent dark-mode switch, mobile layout, no browser errors",
  );
} finally {
  await browser.close();
}
