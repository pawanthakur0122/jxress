// Exam Prep: ReCall AI reads a question paper, fills map gaps, says what to revise and notifies under the bell.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
const base = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const DAY = 86_400_000;

function pdf(text) {
  const stream = text ? `BT /F1 10 Tf 40 740 Td (${text}) Tj ET` : "";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let output = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(output));
    output += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(output);
  output +=
    "xref\n0 6\n0000000000 65535 f \n" +
    offsets
      .slice(1)
      .map((n) => `${String(n).padStart(10, "0")} 00000 n \n`)
      .join("") +
    `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(output);
}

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
  const current = (c) =>
    c.initial * Math.exp(-Math.max(0, Date.now() - Date.parse(c.lastReviewed)) / DAY / c.stability);

  await page.goto(base + "/login");
  await page.getByRole("button", { name: "Explore interactive demo", exact: true }).click();
  await page.waitForURL("**/app/home");
  await page.goto(base + "/app/exams");
  await page.getByRole("heading", { name: "Check a question paper" }).waitFor();

  let ws = await workspace();
  const ranked = [...ws.concepts].sort((a, b) => current(b) - current(a));
  const strong = ranked[0],
    weak = ranked.at(-1),
    course = ws.courses[0];
  assert.ok(current(strong) >= 0.75, "the demo has a strong concept");
  assert.ok(current(weak) < 0.4, "the demo has a weak concept");

  const calls = [];
  await page.route("**/api/v1/voice/paper", async (route) => {
    const body = route.request().postDataJSON();
    calls.push(body);
    await route.fulfill({
      json: {
        result: {
          concepts: [
            {
              title: strong.label,
              matchId: strong.id,
              courseId: strong.courseId,
              description: "",
              keyIdeas: [],
              questions: [{ text: `Explain ${strong.label}.`, marks: 5 }],
            },
            {
              title: weak.label,
              matchId: weak.id,
              courseId: weak.courseId,
              description: "",
              keyIdeas: [],
              questions: [{ text: `Discuss ${weak.label} with an example.`, marks: 10 }],
            },
            {
              title: "B+ tree node splits",
              matchId: null,
              courseId: course.id,
              description: "How a full B+ tree node divides and pushes a key up.",
              keyIdeas: ["Split at the median", "Parent may split too"],
              questions: [{ text: "Explain how a B+ tree node splits on insert.", marks: 8 }],
            },
            {
              title: "Quantum tunnelling",
              matchId: null,
              courseId: null,
              description: "A particle crossing a barrier it classically could not.",
              keyIdeas: [],
              questions: [{ text: "Describe quantum tunnelling.", marks: null }],
            },
          ],
        },
      },
    });
  });

  const upload = (name, buffer) =>
    page.getByLabel("Question paper (PDF)").setInputFiles({ name, mimeType: "application/pdf", buffer });
  const paperText =
    "Q1. Explain indexing. [5 marks] Q2. Discuss transactions with an example. [10 marks] Q3. Explain how a B+ tree node splits on insert. [8 marks] Q4. Describe quantum tunnelling.";

  // 1. Nothing is sent without consent.
  await upload("dbms-2024.pdf", pdf(paperText));
  await page.getByRole("alert").filter({ hasText: "Use ReCall AI to read the paper" }).waitFor();
  assert.equal(calls.length, 0, "no request without consent");

  // 2. A text PDF: concepts are matched, missing ones added to their course, statuses follow map colours.
  await page.getByRole("checkbox", { name: "Use ReCall AI to read the paper", exact: false }).check();
  await upload("dbms-2024.pdf", pdf(paperText));
  const summary = page.locator(".paper-summary");
  await summary.filter({ hasText: "4 concepts" }).waitFor();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].consent, true);
  assert.ok(calls[0].text.includes("B+ tree"), "extracted text is sent");
  assert.equal(calls[0].pdf, undefined, "a text PDF is not uploaded whole");
  assert.ok(calls[0].courses.length > 0 && calls[0].concepts.length > 0);
  assert.ok((await summary.innerText()).includes("1 added to your map"));

  const row = (label) => page.locator(".paper-row").filter({ hasText: label });
  await row("B+ tree node splits").getByText("New · learn it").waitFor();
  await row(strong.label).getByText("No need to revise", { exact: false }).waitFor();
  assert.equal(await row(strong.label).getByRole("link", { name: `Revise ${strong.label}` }).count(), 0);
  await row(weak.label).getByText("Revise now", { exact: false }).waitFor();
  // Every status agrees with the percentage shown.
  for (const text of await page.locator(".paper-status").allInnerTexts()) {
    const pct = Number(text.match(/(\d+)%/)?.[1] ?? -1);
    if (text.startsWith("No need")) assert.ok(pct >= 75, text);
    if (text.startsWith("Revise soon")) assert.ok(pct >= 40 && pct < 75, text);
    if (text.startsWith("Revise now")) assert.ok(pct < 40, text);
  }
  const reviseAll = page.getByRole("link", { name: /^Revise all \d+$/ });
  assert.ok((await reviseAll.getAttribute("href")).includes(weak.id));

  // A concept outside every course is not added silently; the learner picks the course.
  const unplaced = row("Quantum tunnelling");
  await unplaced.getByRole("combobox", { name: "Course for Quantum tunnelling" }).selectOption(course.id);
  await unplaced.getByRole("button", { name: "Add to map", exact: true }).click();
  await row("Quantum tunnelling").getByText("New · learn it").waitFor();
  await summary.filter({ hasText: "2 added to your map" }).waitFor();

  ws = await workspace();
  const added = ws.concepts.filter((c) => ["B+ tree node splits", "Quantum tunnelling"].includes(c.label));
  assert.equal(added.length, 2);
  assert.ok(added.every((c) => c.courseId === course.id && c.initial === 0), "new concepts start unlearned");
  const paperName = "dbms-2024 (" + (new Date().getFullYear() - 1) + ")";
  assert.equal(ws.questions.filter((q) => q.source === paperName && q.confirmed).length, 4);
  const titles = ws.notifications.map((n) => n.title);
  assert.ok(titles.includes("Learn B+ tree node splits"));
  assert.ok(titles.includes(`Revise now: ${weak.label}`));
  assert.ok(titles.some((t) => t.startsWith("No need to revise")));
  assert.equal(ws.notifications[0].tone, "red", "most urgent first");
  console.log("PASS: a question paper is read by ReCall AI, missing concepts join their course, statuses follow map colours");

  // 2b. Every question of the paper is saved under Saved exam questions, each ready to practise aloud.
  const savedPaper = page.locator(".saved-paper").filter({ hasText: paperName });
  await savedPaper.waitFor();
  const asked = [
    `Explain ${strong.label}.`,
    `Discuss ${weak.label} with an example.`,
    "Explain how a B+ tree node splits on insert.",
    "Describe quantum tunnelling.",
  ];
  assert.deepEqual((await savedPaper.locator(".saved-question p").allInnerTexts()).sort(), [...asked].sort());
  const weakQuestion = ws.questions.find((q) => q.text === asked[1]);
  assert.equal(
    await savedPaper.getByRole("link", { name: `Practise aloud: ${asked[1]}`, exact: true }).getAttribute("href"),
    `/app/voice?category=exam&concepts=${weak.id}&question=${weakQuestion.id}`,
  );
  assert.ok(
    (await savedPaper.getByRole("link", { name: "Practise this paper in Voice Studio" }).getAttribute("href")).startsWith(
      "/app/voice?category=exam&concepts=",
    ),
  );
  console.log("PASS: the paper's exact questions are saved in Exam Prep with Practise aloud links");

  // 3. Undo removes what the paper added.
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByText("Undone.", { exact: false }).waitFor();
  ws = await workspace();
  assert.equal(ws.concepts.filter((c) => c.label === "B+ tree node splits").length, 0);
  assert.equal(ws.questions.filter((q) => q.source === paperName).length, 0);
  assert.equal((ws.notifications ?? []).length, 0);
  assert.equal(await page.locator(".saved-paper").filter({ hasText: paperName }).count(), 0, "Undo clears the saved questions");
  console.log("PASS: Undo removes the paper's concepts, questions and notifications");

  // 4. A scanned PDF (no text layer) is sent whole for ReCall AI to read.
  await upload("scanned.pdf", pdf(""));
  await summary.filter({ hasText: "4 concepts" }).waitFor();
  assert.equal(calls.length, 2);
  assert.ok(calls[1].pdf && calls[1].pdf.startsWith("JVBER"), "scanned PDF sent as base64");
  assert.equal(calls[1].text, "");
  console.log("PASS: scanned papers are sent as the PDF itself");

  // 5. The bell: unread count, panel, click-through, mark all read.
  const bell = page.locator(".workspace-notify").getByRole("button", { name: /^Notifications/ });
  const unread = Number((await bell.getAttribute("aria-label")).match(/(\d+) unread/)[1]);
  assert.ok(unread >= 3, "bell shows unread notifications");
  await bell.click();
  const panel = page.getByRole("region", { name: "Notifications" });
  await panel.waitFor();
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  assert.deepEqual(axe.violations.map((v) => v.id), [], "Exam Prep with results and the bell open has no WCAG A/AA violations");
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  await bell.click();
  await panel.getByRole("button", { name: /Learn B\+ tree node splits/ }).click();
  await page.waitForURL("**/app/review?concept=**");
  // Opening a notification marks it read.
  await page.waitForFunction(
    (label) =>
      document.querySelector(".workspace-notify .notify-button")?.getAttribute("aria-label") === label,
    `Notifications, ${unread - 1} unread`,
  );
  await bell.click();
  await panel.getByRole("button", { name: "Mark all as read", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelector(".workspace-notify .notify-button")?.getAttribute("aria-label") === "Notifications",
  );
  console.log("PASS: the bell shows unread notifications, opens them, and marks them read");

  // 6. On a phone the bell sits in the top bar.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".topbar-notify").getByRole("button", { name: "Notifications" }).waitFor();
  assert.equal(await page.locator(".workspace-notify").isVisible(), false);
  console.log("PASS: on mobile the bell moves into the top bar");

  // 7. Practise aloud opens Voice Studio's Exam preparation with that exact question first.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(base + "/app/exams");
  ws = await workspace();
  const scannedQuestion = ws.questions.find((q) => q.text === `Discuss ${weak.label} with an example.` && q.conceptId);
  await page.getByRole("link", { name: `Practise aloud: ${scannedQuestion.text}`, exact: true }).click();
  await page.waitForURL("**/app/voice?category=exam**");
  assert.ok(await page.locator('input[name="voice-category"][value="exam"]').isChecked(), "Exam preparation is chosen");
  assert.equal(await page.getByLabel("Uploaded subject", { exact: true }).inputValue(), weak.courseId);
  const topic = page.locator(".voice-topic-options label").filter({ hasText: weak.label });
  assert.ok(await topic.locator("input").isChecked(), "the question's concept is selected");
  await topic.getByText("1 exam paper question", { exact: true }).waitFor();
  await page.getByText("Gemini will ask the 1 question from your exam papers for these topics first, word for word.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Begin practice", exact: true }).click();
  const starting = page.getByRole("region", { name: "Starting question" });
  await starting.getByText("From your exam paper", { exact: true }).waitFor();
  assert.equal(await starting.getByRole("heading", { level: 2 }).innerText(), scannedQuestion.text);
  console.log("PASS: Practise aloud opens Voice Studio's Exam preparation with the paper's exact question first");

  assert.deepEqual(errors, [], "no browser errors");
  await context.close();
} catch (e) {
  for (const p of browser.contexts().flatMap((c) => c.pages()))
    console.error(p.url(), (await p.locator("body").innerText()).slice(-2500));
  throw e;
} finally {
  await browser.close();
}
