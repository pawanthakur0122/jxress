// Run against `npm run demo`. Exercises the app without keys or a backend.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const errors = [];
const externalRequests = [];
await context.route("**/*", async (route) => {
  const url = new URL(route.request().url());
  if (["http:", "https:"].includes(url.protocol) && url.origin !== new URL(base).origin) {
    externalRequests.push(url.href);
    return route.abort();
  }
  return route.continue();
});
const page = await context.newPage();
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text());
});
page.setDefaultTimeout(15000);

try {
  await page.goto(`${base}/login?fixture=merged`);
  await page.getByRole("button", { name: "Try demo", exact: true }).click();
  await page.waitForURL("**/app/home");
  await page.locator(".home-summary strong").waitFor();
  assert.match(await page.locator(".home-summary").innerText(), /2 courses/);
  await page.locator("canvas").waitFor();
  console.log("PASS: enter demo without credentials; sample map loads");

  await page.getByRole("link", { name: "Guide", exact: true }).click();
  await page.locator(".guide-row").first().click();
  await page.locator(".explanation h2").first().waitFor();
  assert.ok((await page.locator(".explanation").innerText()).length > 100);
  await page.getByRole("button", { name: "Got it", exact: true }).click();
  await page.getByText("Reviewed. Retention is back to 100%", { exact: false }).waitFor();
  console.log("PASS: dummy explanation and review update");

  await page.getByRole("button", { name: "Take quiz", exact: true }).click();
  await page.getByRole("button", { name: "No, quiz me", exact: true }).click();
  await page.locator(".question").first().waitFor();
  const questions = page.locator(".question");
  assert.equal(await questions.count(), 10);
  for (const question of await questions.all()) await question.locator(".option").first().click();
  await page.getByRole("button", { name: "Submit quiz", exact: true }).click();
  await page.locator(".result-card").waitFor();
  assert.match(await page.locator(".result-card").innerText(), /of 19 points/);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  console.log("PASS: dummy quiz generates ten questions and returns a score");

  await page.getByRole("link", { name: "Exam prep", exact: true }).click();
  const course = page.locator(".exam-card").first();
  await course.getByRole("button", { name: "1 week", exact: true }).click();
  await course.getByRole("button", { name: "Use sample paper", exact: true }).click();
  await course.getByRole("button", { name: "Map questions to concepts", exact: true }).click();
  await page.locator(".pill-hot").first().waitFor();
  await page.getByRole("button", { name: "Teach back", exact: true }).first().click();
  await page.locator(".teach textarea").fill(
    "This concept connects important ideas and helps solve a problem step by step. For example, we can compare possible choices, because each choice changes the next step and the final outcome. We check the result to understand which approach works best.",
  );
  await page.getByRole("button", { name: "Score my explanation", exact: true }).click();
  await page.locator(".teach-result").waitFor();
  await page.getByRole("button", { name: "Save result to my map", exact: true }).click();
  await page.locator(".teach .note-ok").waitFor();
  await page.reload();
  await page.locator(".plan-row:not(.plan-head)").first().waitFor();
  assert.ok(await page.locator(".pill-hot").count() > 0);
  console.log("PASS: exam forecast, sample paper matching and teach-back; plan survives reload");

  await page.getByRole("link", { name: "Upload Course", exact: true }).click();
  await page.getByRole("button", { name: "Use sample notes", exact: true }).click();
  await page.getByRole("button", { name: "Build my map", exact: true }).click();
  await page.waitForURL("**/app/home", { timeout: 30000 });
  await page.locator(".home-summary strong").waitFor();
  assert.match(await page.locator(".home-summary").innerText(), /3 courses/);
  console.log("PASS: sample upload adds a course without sending a file");

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.waitForURL(`${base}/`);
  await page.getByRole("button", { name: "Try demo", exact: true }).first().click();
  await page.waitForURL("**/app/home");
  await page.locator(".home-summary strong").waitFor();
  assert.match(await page.locator(".home-summary").innerText(), /3 courses/);
  assert.deepEqual(externalRequests, [], "Demo must not request external services");
  assert.deepEqual(errors, [], "Demo must not have browser errors");
  console.log("PASS: landing-page demo entry; no external requests or browser errors");
} finally {
  await browser.close();
}
