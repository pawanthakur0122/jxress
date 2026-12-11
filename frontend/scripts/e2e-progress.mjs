// Progress: a LeetCode-style review streak, and each course's weakest concepts with test and revise buttons.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
const base = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const DAY = 86_400_000;
const dayKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const workspace = () =>
    page.evaluate(async () => {
      const id = JSON.parse(sessionStorage.getItem("recall.device-session")).idToken.slice(7);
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
  const retention = (c) =>
    c.initial * Math.exp(-Math.max(0, Date.now() - Date.parse(c.lastReviewed)) / DAY / c.stability);
  const todayCell = () => page.locator(`.streak-day[data-day="${dayKey(new Date())}"]`);
  const headline = () => page.locator(".streak-head h2").innerText();

  await page.goto(base + "/login");
  await page.getByRole("button", { name: "Explore interactive demo", exact: true }).click();
  await page.waitForURL("**/app/home");
  await page.goto(base + "/app/progress");
  await page.getByRole("region", { name: "Review streak" }).waitFor();
  const ws = await workspace();

  // The weekly chart and the Voice Studio history are gone.
  const text = await page.locator("main").innerText();
  assert.ok(!text.includes("Concepts learned per week"));
  assert.ok(!text.includes("Voice Studio practice"));
  assert.equal(await page.locator(".voice-practice-report").count(), 0);

  // Streak: one square per day of the past year, green where reviews happened.
  const yearAgo = Date.now() - 365 * DAY;
  const inYear = ws.reviews.filter((r) => Date.parse(r.at) > yearAgo);
  assert.match(await headline(), new RegExp(`^${inYear.length} reviews? in the past one year`));
  const activeDays = new Set(inYear.map((r) => dayKey(new Date(r.at))));
  assert.equal(await page.locator(".streak-day[data-day]:not([data-level='0'])").count(), activeDays.size);
  for (const key of activeDays)
    assert.notEqual(await page.locator(`.streak-day[data-day="${key}"]`).getAttribute("data-level"), "0");
  assert.equal(await todayCell().count(), 1, "today has a square");
  const labels = await page.locator(".streak-month-label").allInnerTexts();
  assert.ok(labels.length >= 12 && labels.length <= 13, "a year of month blocks");
  console.log("PASS: the streak calendar marks every day with a review over the past year");

  // Summary tiles come from the workspace: streak, concepts revised, pending revisions.
  const tiles = async () => ({
    streak: await page.locator('[data-metric="streak"] strong').innerText(),
    revised: await page.locator('[data-metric="revised"] strong').innerText(),
    pending: await page.locator('[data-metric="pending"] strong').innerText(),
    calendarStreak: await page.locator(".streak-stats div").filter({ hasText: "Current streak" }).locator("dd").innerText(),
  });
  const expectTiles = async (w) => {
    const t = await tiles(),
      ids = new Set(w.concepts.map((c) => c.id)),
      revised = new Set(w.reviews.map((r) => r.conceptId).filter((id) => ids.has(id))).size,
      pending = w.concepts.filter((c) => retention(c) < w.preferences.target).length;
    assert.equal(t.streak, t.calendarStreak, "the streak tile matches the calendar");
    assert.equal(t.revised.replace(/\s+/g, " "), `${revised} / ${w.concepts.length}`);
    assert.equal(t.pending, String(pending));
  };
  const text2 = await page.locator(".progress-metrics").innerText();
  for (const old of ["successful recalls per study minute", "recall success, no hints", "average review"])
    assert.ok(!text2.includes(old), `"${old}" is gone`);
  await expectTiles(ws);
  console.log("PASS: summary shows the current streak, concepts revised so far and pending revisions");

  // Concepts to revise: each course lists its weakest concepts first, below the target.
  const target = ws.preferences.target;
  for (const course of ws.courses) {
    const card = page.locator(".weak-course").filter({ has: page.getByRole("heading", { name: course.name, exact: true }) });
    const expected = ws.concepts
      .filter((c) => c.courseId === course.id && retention(c) < target)
      .sort((a, b) => retention(a) - retention(b));
    const shown = await card.locator(".weak-name strong").allInnerTexts();
    assert.deepEqual(shown, expected.slice(0, 3).map((c) => c.label), `${course.name} weakest first`);
    if (expected.length > 3) {
      await card.getByRole("button", { name: `Show ${expected.length - 3} more` }).click();
      assert.equal(await card.locator(".weak-row").count(), expected.length);
      await card.getByRole("button", { name: "Show fewer" }).click();
    }
  }
  const weakest = ws.concepts
    .filter((c) => c.courseId === ws.courses[0].id)
    .sort((a, b) => retention(a) - retention(b))[0];
  const test = page.getByRole("link", { name: `Test the concept: ${weakest.label}`, exact: true });
  const revise = page.getByRole("link", { name: `Revise the concept: ${weakest.label}`, exact: true });
  assert.match(await test.getAttribute("href"), new RegExp(`/app/review\\?concept=${weakest.id}&method=quiz$`));
  assert.match(await revise.getAttribute("href"), new RegExp(`/app/review\\?concept=${weakest.id}&method=voice-recall$`));
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  assert.deepEqual(axe.violations.map((v) => v.id), []);
  console.log("PASS: every course lists its weakest concepts with Test the concept and Revise the concept");

  // Revising asks a question on the Review page; finishing it marks today on the calendar.
  const before = { total: inYear.length, today: Number(await todayCell().getAttribute("data-level")) };
  await revise.click();
  await page.waitForURL(`**/app/review?concept=${weakest.id}&method=voice-recall`);
  await page.locator(".recall-question").first().waitFor();
  assert.ok((await page.locator("main").innerText()).includes(weakest.label));
  for (let q = 1; q <= 3; q++) {
    await page
      .getByLabel("Your answer or corrected transcript", { exact: true })
      .fill("It keeps related changes together and safe, and I need more practice.");
    await page.getByRole("button", { name: "Assess my answer", exact: true }).click();
    const next = page.getByRole("button", { name: "Next question", exact: true });
    const save = page.getByRole("button", { name: "Save review and continue", exact: true });
    await next.or(save).first().waitFor();
    if (await save.isVisible()) break;
    await next.click();
  }
  await page.getByRole("button", { name: "Save review and continue", exact: true }).click();
  await page.waitForFunction(
    (n) => {
      const id = JSON.parse(sessionStorage.getItem("recall.device-session")).idToken.slice(7);
      return new Promise((resolve) => {
        const r = indexedDB.open("recall-workspaces", 1);
        r.onsuccess = () => {
          const g = r.result.transaction("workspaces").objectStore("workspaces").get(id);
          g.onsuccess = () => resolve(g.result.reviews.length > n);
        };
      });
    },
    ws.reviews.length,
  );
  await page.goto(base + "/app/progress");
  await page.getByRole("region", { name: "Review streak" }).waitFor();
  assert.match(await headline(), new RegExp(`^${before.total + 1} reviews in the past one year`));
  assert.ok(Number(await todayCell().getAttribute("data-level")) > before.today, "today turned green");
  assert.ok(Number(await todayCell().getAttribute("data-level")) >= 1);
  await page.getByText("You reviewed today. Your streak is safe.", { exact: true }).waitFor();
  const current = await page.locator(".streak-stats div").filter({ hasText: "Current streak" }).locator("dd").innerText();
  assert.match(current, /^[1-9]\d* days?$/);
  await expectTiles(await workspace());
  assert.equal((await tiles()).streak, current);
  console.log("PASS: Revise the concept asks a question on Review, and saving it marks today on the streak and updates the summary");

  // Test the concept opens the quiz for that concept.
  await page.getByRole("link", { name: /^Test the concept: / }).first().click();
  await page.waitForURL(/\/app\/review\?concept=.+&method=quiz$/);
  await page.locator(".recall-question, .review-quiz, main").first().waitFor();
  await page.goto(base + "/app/progress");
  await page.getByRole("region", { name: "Review streak" }).waitFor();

  // The range picker switches to a calendar year.
  const year = new Date().getFullYear();
  await page.getByLabel("Streak range", { exact: true }).selectOption(String(year));
  assert.match(await headline(), new RegExp(` in ${year}$`));
  assert.equal(await page.locator(".streak-month-label").count(), 12);
  assert.equal((await page.locator(".streak-month-label").allInnerTexts())[0], new Date(year, 0, 1).toLocaleDateString(undefined, { month: "short" }));
  await page.getByLabel("Streak range", { exact: true }).selectOption("current");
  console.log("PASS: Test the concept opens the quiz, and the range picker switches between the past year and a calendar year");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "no page overflow on mobile");
  const mobileAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  assert.deepEqual(mobileAxe.violations.map((v) => v.id), [], "the scrolling calendar is keyboard reachable");
  assert.deepEqual(errors, []);
  console.log("PASS: Progress fits on mobile with no browser errors");
} finally {
  await browser.close();
}
