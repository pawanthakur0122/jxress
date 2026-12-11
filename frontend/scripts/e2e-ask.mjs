// Ask AI personal helper: forgetting report, learn popup, Gemini answers, review hand-off.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
const base = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const calls = { assistant: [], learn: [] };
  await page.route("**/api/v1/voice/assistant", async (route) => {
    const body = route.request().postDataJSON();
    calls.assistant.push(body);
    if (/photosynthesis/i.test(body.question))
      return route.fulfill({
        json: {
          result: {
            intent: "answer",
            language: "en-IN",
            answer: "**Photosynthesis** turns light into chemical energy.\n\n- Light reactions\n- Calvin cycle\n\n[unsafe](javascript:alert(1))",
            conceptIds: [],
            basis: "general",
          },
        },
      });
    await route.fulfill({
      json: {
        result: {
          intent: "answer",
          language: "hi-IN",
          answer: "TCP भरोसेमंद है, UDP तेज़ है।",
          conceptIds: body.notes.slice(0, 1).map((n) => n.conceptId),
          basis: "notes",
        },
      },
    });
  });
  await page.route("**/api/v1/voice/learn", async (route) => {
    const { context: topic } = route.request().postDataJSON();
    calls.learn.push(topic);
    await route.fulfill({
      json: {
        result: {
          conceptId: topic.conceptId,
          summary: `Learn ${topic.title} again.`,
          explanation: `## ${topic.title}\nA clear explanation from your notes.`,
          focusPoints: ["Point one", "Point two"],
          corrections: [],
          practiceQuestions: [
            `Studied question 1 about ${topic.title}?`,
            `Studied question 2 about ${topic.title}?`,
            `Studied question 3 about ${topic.title}?`,
          ],
          resources: [
            {
              title: `${topic.title} video`,
              type: "video",
              url: "https://www.youtube.com/results?search_query=x",
            },
          ],
        },
      },
    });
  });
  await page.goto(base + "/login");
  await page
    .getByRole("button", { name: "Explore interactive demo", exact: true })
    .click();
  await page.waitForURL("**/app/home");
  await page.goto(base + "/app/ask");
  const input = page.getByRole("textbox", {
    name: "Ask about anything you’ve learned",
  });

  // 1. "About to forget" is answered instantly from the Knowledge Map, without Gemini.
  await input.fill("Tell me the concepts that I am about to forget");
  await page.getByRole("button", { name: "Ask a question", exact: true }).click();
  const card = page.getByRole("region", { name: "Concepts you’re about to forget" });
  await card.waitFor();
  assert.ok((await card.locator(".forgetting-course").count()) >= 1, "grouped by course");
  assert.ok(
    (await card.getByRole("link", { name: "Open weak concepts on the Knowledge Map" }).getAttribute("href")).includes("risk=true"),
  );
  const dialog = page.getByRole("dialog", { name: "Some concepts are fading fast" });
  await dialog.waitFor();
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  assert.deepEqual(
    axe.violations.map((v) => v.id),
    [],
    "Ask AI with the learn popup open has no WCAG A/AA violations",
  );
  // Choosing a concept without consent closes the popup and asks permission in the chat.
  await dialog.locator(".learn-choice").first().click();
  await dialog.waitFor({ state: "hidden" });
  const permission = page.locator(".ask-consent-turn");
  await permission.waitFor();
  await permission.getByRole("button", { name: "Cancel", exact: true }).click();
  await permission.waitFor({ state: "hidden" });
  assert.equal(calls.assistant.length + calls.learn.length, 0, "no Gemini call without consent");
  // "Not now" also closes it.
  assert.equal(await page.locator(".forgetting-card").count(), 0, "choosing a weak topic removes the forgetting card");
  await input.fill("Tell me the concepts that I am about to forget");
  await page.getByRole("button", { name: "Ask a question", exact: true }).click();
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "Not now", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  console.log("PASS: forgetting question shows weak concepts per course with retention, map link and a learn popup for at-risk concepts");

  // 2. The same question in Kannada, Hindi and Nepali.
  for (const [q, title] of [
    ["ನಾನು ಯಾವ ಪರಿಕಲ್ಪನೆಗಳನ್ನು ಮರೆಯುತ್ತಿದ್ದೇನೆ?", "ನೀವು ಮರೆಯಲಿರುವ ಪರಿಕಲ್ಪನೆಗಳು"],
    ["मैं कौन से टॉपिक भूल रहा हूँ?", "जो अवधारणाएँ आप भूलने वाले हैं"],
    ["म कुन विषय बिर्सँदै छु?", "तपाईंले बिर्सन लागेका अवधारणाहरू"],
  ]) {
    await input.fill(q);
    await page.getByRole("button", { name: "Ask a question", exact: true }).click();
    await page.getByRole("region", { name: title }).last().waitFor();
    const open = page.getByRole("dialog");
    if (await open.isVisible()) await open.locator(".btn-quiet").click();
  }
  console.log("PASS: Kannada, Hindi and Nepali forgetting questions get answers in that language");

  // 3. A question the notes don't cover: offer ReCall AI, then answer from general knowledge.
  await input.fill("How does photosynthesis work?");
  await input.press("Enter"); // Enter sends
  const gapTurn = page.locator(".ask-turn").filter({ hasText: "How does photosynthesis work?" });
  await gapTurn.getByText("isn’t covered in your notes", { exact: false }).waitFor();
  assert.equal(calls.assistant.length, 0, "nothing sent before the learner chooses ReCall AI");
  await gapTurn.getByRole("button", { name: "Answer with ReCall AI", exact: true }).click();
  await gapTurn.locator(".ask-markdown strong").filter({ hasText: "Photosynthesis" }).waitFor();
  assert.equal(await gapTurn.locator(".ask-markdown li").count(), 2, "Markdown lists render");
  assert.equal(await gapTurn.locator(".ask-markdown a").count(), 0, "generated links are not clickable");
  await gapTurn.getByText("General knowledge · not from your notes").waitFor();
  assert.equal(calls.assistant.length, 1);
  assert.equal(calls.assistant[0].general, true);
  assert.ok(
    await page.getByRole("checkbox", { name: "Use ReCall AI", exact: false }).isChecked(),
    "choosing ReCall AI turns it on for the next questions",
  );
  // Shift+Enter adds a line instead of sending.
  await input.fill("line one");
  await input.press("Shift+Enter");
  assert.equal(await input.inputValue(), "line one\n");
  await input.fill("");
  console.log("PASS: questions outside the notes are answered by ReCall AI from general knowledge, clearly labelled");

  // 4. With ReCall AI on, other questions are answered in the asker's language.
  await page.getByRole("checkbox", { name: "Use ReCall AI", exact: false }).check();
  await input.fill("TCP और UDP में क्या अंतर है?");
  await page.getByRole("button", { name: "Ask a question", exact: true }).click();
  await page.locator(".ask-gemini-answer").filter({ hasText: "TCP भरोसेमंद है" }).waitFor();
  assert.equal(calls.assistant.length, 2);
  assert.ok(calls.assistant[1].memory.length > 0, "memory estimates sent");
  assert.ok(calls.assistant[1].notes.length > 0, "related notes sent");
  assert.ok(calls.assistant[1].history.length > 0, "earlier answers are sent as conversation context");
  console.log("PASS: Gemini answers questions in the language they were asked");

  // 5. Learn an at-risk concept, then review exactly what was studied.
  await input.fill("What concepts am I about to forget?");
  await page.getByRole("button", { name: "Ask a question", exact: true }).click();
  const learnDialog = page.getByRole("dialog", { name: "Some concepts are fading fast" });
  await learnDialog.waitFor();
  const choice = learnDialog.locator(".learn-choice").first();
  const label = (await choice.locator(".learn-choice-label").innerText()).replace(/^Learn /, "");
  await choice.click();
  await learnDialog.waitFor({ state: "hidden" });
  await page.locator(".learn-title").filter({ hasText: label }).waitFor();
  assert.equal(calls.learn.length, 1);
  await page.getByText("Studied question 1", { exact: false }).first().waitFor();
  console.log("PASS: clicking a concept asks Gemini for material to learn and revise it");
  assert.equal(await page.locator(".forgetting-card").count(), 0, "choosing a weak topic removes the forgetting card");
  // Learning a second concept shows one bar to review everything studied.
  await input.fill("What concepts am I about to forget?");
  await page.getByRole("button", { name: "Ask a question", exact: true }).click();
  await learnDialog.waitFor();
  const secondChoice = learnDialog
    .locator(".learn-choice")
    .filter({ hasNot: page.locator(".learn-choice-label", { hasText: label }) })
    .first();
  const second = (await secondChoice.locator(".learn-choice-label").innerText()).replace(/^Learn /, "");
  await secondChoice.click();
  await learnDialog.waitFor({ state: "hidden" });
  await page.locator(".learn-title").filter({ hasText: second }).waitFor();
  const bar = page.locator(".ask-studied");
  await bar.filter({ hasText: label }).filter({ hasText: second }).waitFor();
  assert.ok(
    (await bar.getByRole("link").getAttribute("href")).includes(","),
    "review-all link covers both studied concepts",
  );
  await page
    .locator(".ask-turn")
    .filter({ has: page.locator(".learn-title", { hasText: label }) })
    .getByRole("link", { name: "Review your understanding", exact: true })
    .click();
  await page.waitForURL("**/app/review?**from=ask**");
  await page.locator(".ask-review-banner").filter({ hasText: label }).waitFor();
  await page
    .locator(".recall-question")
    .filter({ hasText: `Studied question 1 about ${label}` })
    .waitFor();
  assert.ok((await page.locator(".recall-session-top").innerText()).includes("1 of 1"));
  console.log("PASS: Review your understanding opens Review on exactly the studied concept with questions from what was learned");

  // 6. Coming back keeps the conversation; New chat starts over.
  await page.goto(base + "/app/ask");
  await page.locator(".learn-title").filter({ hasText: label }).waitFor();
  await page.locator(".ask-turn").filter({ hasText: "photosynthesis" }).first().waitFor();
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  await page.getByRole("heading", { name: "What would you like to revise?" }).waitFor();
  assert.equal(await page.locator(".ask-turn").count(), 0);
  assert.ok(
    await page.getByRole("checkbox", { name: "Use ReCall AI", exact: false }).isChecked(),
    "the ReCall AI choice is remembered",
  );
  console.log("PASS: the conversation survives leaving the page, New chat clears it");
  assert.deepEqual(errors, [], "no browser errors");
  await context.close();
} catch (e) {
  for (const p of browser.contexts().flatMap((c) => c.pages()))
    console.error(p.url(), (await p.locator("body").innerText()).slice(-3000));
  throw e;
} finally {
  await browser.close();
}
