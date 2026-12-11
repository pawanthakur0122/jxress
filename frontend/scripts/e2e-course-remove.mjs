// Knowledge Map: removing a course takes it, and everything that belongs to it, out of every page.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
const base = process.env.BASE_URL ?? "http://127.0.0.1:5173";

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const store = (write) =>
    page.evaluate(async (next) => {
      const id = JSON.parse(sessionStorage.getItem("recall.device-session")).idToken.slice(7);
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open("recall-workspaces", 1);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      if (next)
        return await new Promise((resolve, reject) => {
          const t = db.transaction("workspaces", "readwrite");
          t.objectStore("workspaces").put(next);
          t.oncomplete = () => resolve(next);
          t.onerror = () => reject(t.error);
        });
      return await new Promise((resolve, reject) => {
        const r = db.transaction("workspaces").objectStore("workspaces").get(id);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    }, write ?? null);

  await page.goto(base + "/login");
  await page.getByRole("button", { name: "Explore interactive demo", exact: true }).click();
  await page.waitForURL("**/app/home");
  await page.goto(base + "/app/library");
  await page.getByRole("heading", { name: "Library", exact: true }).waitFor();

  // Give the course something in every corner of the workspace.
  const seeded = await store();
  const course = seeded.courses[0],
    other = seeded.courses[1];
  const ids = seeded.concepts.filter((c) => c.courseId === course.id).map((c) => c.id);
  const kept = seeded.concepts.find((c) => c.courseId === other.id);
  assert.ok(ids.length > 1, "the demo course has concepts");
  const now = new Date().toISOString();
  seeded.sources.push({ id: "upload-1", name: "lecture.pdf", text: "notes", type: "pdf", createdAt: now });
  seeded.courseImports = { ...(seeded.courseImports ?? {}), [course.id]: { sourceIds: ["upload-1"] } };
  seeded.exams.push({ id: "joint", title: "Joint final", category: "University", date: "2027-05-01", courseIds: [course.id, other.id], syllabus: "", dailyMinutes: 30 });
  seeded.questions.push(
    { id: "q-removed", text: "Explain indexing.", conceptId: ids[0], confidence: 1, confirmed: true, year: 2025, marks: 5, source: "paper.pdf" },
    { id: "q-kept", text: "Explain TCP.", conceptId: kept.id, confidence: 1, confirmed: true, year: 2025, marks: 5, source: "paper.pdf" },
  );
  seeded.voiceSessions = [
    { id: "v-removed", category: "viva", courseId: course.id, courseName: course.name, startedAt: now, updatedAt: now, status: "completed", selectedTopics: [], topics: [], confusionChecked: true },
    { id: "v-kept", category: "viva", courseId: other.id, courseName: other.name, startedAt: now, updatedAt: now, status: "completed", selectedTopics: [], topics: [], confusionChecked: true },
  ];
  seeded.quizzes = { [ids[0]]: { key: "k", generatedAt: now, questions: [] }, [kept.id]: { key: "k", generatedAt: now, questions: [] } };
  seeded.deferrals = { [ids[1]]: now, [kept.id]: now };
  seeded.notifications = [
    { id: "n1", key: `paper:p:revise:${ids[0]}`, tone: "red", title: "Revise", body: "", href: `/app/review?concept=${ids[0]}`, at: now, read: false },
    { id: "n2", key: `paper:p:revise:${kept.id}`, tone: "red", title: "Revise", body: "", href: `/app/review?concept=${kept.id}`, at: now, read: false },
  ];
  seeded.crossCourseLinks = [{ sourceCourseId: course.id, targetCourseId: other.id, sharedConceptIds: [ids[0], kept.id], description: "" }];
  await store(seeded);
  await page.evaluate(
    ([courseId, conceptId]) =>
      localStorage.setItem(
        "examprep:v1",
        JSON.stringify({ exams: { [courseId]: { label: "Final", date: "2027-05-01" } }, papers: { [courseId]: "Q1" }, pyqHits: { [conceptId]: 2 }, teachBack: { [conceptId]: { score: 1, at: "x" } } }),
      ),
    [course.id, ids[0]],
  );
  const before = await store();

  await page.goto(base + "/app/map");
  await page.locator(".synapse-map").waitFor();
  // With all courses showing, the dialog asks which course to remove.
  await page.getByRole("button", { name: "Remove course", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Remove a course" });
  await picker.waitFor();
  assert.ok(await picker.getByRole("button", { name: "Remove course", exact: true }).isDisabled(), "nothing removed before a course is chosen");
  await picker.getByRole("combobox").selectOption(other.id);
  await page.getByRole("dialog", { name: `Remove ${other.name}?` }).waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.locator(".course-filter select").first().selectOption(course.id);
  await page.getByRole("button", { name: "Remove course", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: `Remove ${course.name}?` });
  await dialog.waitFor();
  assert.match(await dialog.innerText(), new RegExp(`${ids.length} concepts`));
  const axe = await new AxeBuilder({ page }).include(".remove-course-dialog").withTags(["wcag2a", "wcag2aa"]).analyze();
  assert.deepEqual(axe.violations.map((v) => v.id), []);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal((await store()).courses.length, before.courses.length, "Cancel keeps the course");
  console.log("PASS: Remove course is always on the map, asks which course when none is chosen, explains what goes, and Cancel keeps it");

  await page.getByRole("button", { name: "Remove course", exact: true }).click();
  await dialog.getByRole("button", { name: "Remove course", exact: true }).click();
  await page.getByRole("status").filter({ hasText: `${course.name} was removed.` }).waitFor();
  assert.equal(await page.locator(".course-filter select").first().inputValue(), "");
  assert.equal(await page.locator(`.course-filter option[value="${course.id}"]`).count(), 0);

  const after = await store();
  const gone = new Set(ids);
  assert.ok(!after.courses.some((c) => c.id === course.id), "course removed");
  assert.equal(after.courses.length, before.courses.length - 1);
  assert.ok(!after.concepts.some((c) => c.courseId === course.id || gone.has(c.id)), "concepts removed");
  assert.ok(after.concepts.some((c) => c.id === kept.id), "other courses keep their concepts");
  assert.ok(!after.edges.some((e) => gone.has(e.source) || gone.has(e.target)), "links removed, including cross-course");
  assert.ok(!after.reviews.some((r) => gone.has(r.conceptId)), "review history removed");
  assert.ok(after.reviews.length > 0, "other review history kept");
  assert.ok(!after.sources.some((s) => s.id === "upload-1" || s.id === `sample-source-0`), "uploaded notes removed");
  assert.ok(after.sources.some((s) => s.id === "sample-source-1"), "other notes kept");
  assert.deepEqual(after.questions.map((q) => q.id), before.questions.filter((q) => !gone.has(q.conceptId)).map((q) => q.id));
  assert.ok(!after.exams.some((e) => e.courseIds.includes(course.id)), "no exam still lists the course");
  assert.ok(!after.exams.some((e) => e.courseIds.length === 0), "exams for only this course are removed");
  assert.deepEqual(after.exams.find((e) => e.id === "joint").courseIds, [other.id]);
  assert.deepEqual(after.voiceSessions.map((v) => v.id), ["v-kept"]);
  assert.deepEqual(Object.keys(after.quizzes), [kept.id]);
  assert.deepEqual(Object.keys(after.deferrals), [kept.id]);
  assert.deepEqual(after.notifications.map((n) => n.id), ["n2"]);
  assert.deepEqual(after.crossCourseLinks, []);
  assert.ok(!after.courseImports?.[course.id], "upload record removed");
  const prep = await page.evaluate(() => JSON.parse(localStorage.getItem("examprep:v1")));
  assert.deepEqual(prep, { exams: {}, papers: {}, pyqHits: {}, teachBack: {} });
  console.log("PASS: removing a course deletes its concepts, links, history, notes, questions, exams, voice practice, quizzes, notifications and exam prep, and keeps other courses");

  for (const path of ["map", "library", "exams", "review", "progress", "home", "ask", "voice"]) {
    await page.goto(`${base}/app/${path}`);
    await page.waitForTimeout(700);
    const text = await page.locator("main").innerText();
    assert.ok(!text.includes(course.name), `${path} no longer shows ${course.name}`);
  }
  assert.deepEqual(errors, []);
  console.log("PASS: the removed course no longer appears on any page, with no browser errors");
} finally {
  await browser.close();
}
