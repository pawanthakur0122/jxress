import assert from "node:assert/strict";
import { chromium } from "playwright";
const base = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const browser = await chromium.launch({
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
async function open(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(base + "/login");
  await page
    .getByRole("button", { name: "Explore interactive demo", exact: true })
    .click();
  await page.waitForURL("**/app/home");
  await page.goto(base + "/app/capture");
  await page
    .getByLabel("Notes or editable transcript", { exact: true })
    .waitFor();
  return page;
}
const workspaceReviews = () =>
  recognizedPage.evaluate(async () => {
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
      r.onsuccess = () => resolve(r.result.reviews.length);
      r.onerror = () => reject(r.error);
    });
  });
let recognizedPage;
try {
  const unsupported = await browser.newContext();
  await unsupported.addInitScript(() => {
    Object.defineProperty(window, "SpeechRecognition", {
      value: undefined,
      configurable: true,
    });
    Object.defineProperty(window, "webkitSpeechRecognition", {
      value: undefined,
      configurable: true,
    });
  });
  const page = await open(unsupported);
  await page
    .getByRole("button", { name: "Start microphone", exact: true })
    .click();
  await page
    .getByText("Allow browser speech processing first, or type your answer.", {
      exact: true,
    })
    .waitFor();
  await page
    .getByRole("checkbox", {
      name: "Allow browser speech recognition.",
      exact: false,
    })
    .check();
  await page
    .getByRole("button", { name: "Start microphone", exact: true })
    .click();
  await page
    .getByText(
      "Speech recognition is unavailable in this browser. Type your response instead.",
      { exact: true },
    )
    .waitFor();
  await page
    .getByLabel("Notes or editable transcript", { exact: true })
    .fill("A typed fallback remains available without a microphone.");
  await page
    .getByRole("button", { name: "Preview concepts", exact: true })
    .click();
  assert.equal(
    await page.locator(".capture-preview .capture-candidate").count(),
    1,
  );
  await unsupported.close();
  console.log(
    "PASS: no recognition support and no speech consent both offer a working typed fallback",
  );
  const denied = await browser.newContext();
  await denied.addInitScript(() => {
    window.SpeechRecognition = class {
      start() {}
      abort() {}
    };
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        throw new DOMException("Permission denied", "NotAllowedError");
      },
    });
  });
  const deniedPage = await open(denied);
  await deniedPage
    .getByRole("checkbox", {
      name: "Allow browser speech recognition.",
      exact: false,
    })
    .check();
  await deniedPage
    .getByRole("button", { name: "Start microphone", exact: true })
    .click();
  await deniedPage
    .getByText(
      "The microphone could not be opened. Check permission or use typing.",
      { exact: true },
    )
    .waitFor();
  await denied.close();
  console.log("PASS: microphone permission denial preserves text entry");
  const supported = await browser.newContext({ permissions: ["microphone"] });
  await supported.addInitScript(() => {
    window.__speech = { stops: 0, cancels: 0, starts: 0 };
    const original = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await original(constraints);
      for (const track of stream.getTracks()) {
        const stop = track.stop.bind(track);
        track.stop = () => {
          window.__speech.stops++;
          stop();
        };
      }
      return stream;
    };
    window.SpeechRecognition = class {
      start() {
        window.__speech.starts++;
        setTimeout(
          () =>
            this.onresult?.({
              resultIndex: 0,
              results: [
                Object.assign(
                  [
                    {
                      transcript:
                        "An index finds rows without scanning the full table.",
                    },
                  ],
                  { isFinal: true },
                ),
              ],
            }),
          100,
        );
      }
      abort() {
        this.onend?.();
      }
      stop() {
        this.onend?.();
      }
    };
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        cancel() {
          window.__speech.cancels++;
        },
        speak(utterance) {
          setTimeout(() => utterance.onend?.(), 50);
        },
      },
      configurable: true,
    });
  });
  const recognized = await open(supported);
  recognizedPage = recognized;
  await recognized
    .getByRole("checkbox", {
      name: "Allow browser speech recognition.",
      exact: false,
    })
    .check();
  await recognized
    .getByRole("button", { name: "Start microphone", exact: true })
    .click();
  await recognized.waitForFunction(() =>
    document.querySelector("textarea")?.value.includes("An index finds rows"),
  );
  await recognized
    .getByRole("button", { name: "Stop microphone", exact: true })
    .click();
  assert.ok((await recognized.evaluate(() => window.__speech)).stops >= 1);
  await recognized
    .getByLabel("Notes or editable transcript", { exact: true })
    .fill(
      "Corrected transcript: an index locates rows efficiently. Indexes add storage and write overhead.",
    );
  await recognized
    .getByRole("button", { name: "Preview concepts", exact: true })
    .click();
  assert.ok(
    await recognized
      .locator(".capture-preview textarea")
      .first()
      .inputValue()
      .then((v) => v.includes("Corrected transcript")),
  );
  const calls = { transcribe: [], evaluate: 0, study: 0 };
  await recognized.route("**/api/v1/voice/transcribe", async (route) => {
    calls.transcribe.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        result: { transcript: "An index speeds up lookups.", clarity: "clear" },
      },
    });
  });
  await recognized.route("**/api/v1/voice/evaluate", async (route) => {
    const n = ++calls.evaluate;
    // Topic 1: miss, retry passes, two more passing questions. Topic 2: three misses.
    const pass = n >= 2 && n <= 4;
    await route.fulfill({
      json: {
        result: {
          method: "gemini",
          score: pass ? 0.9 : 0.35,
          covered: ["Faster lookup"],
          missing: pass ? [] : ["Write overhead"],
          misconceptions: [],
          feedback: pass ? "Complete." : "Lookup is right; writes are missing.",
          followUp: `Follow-up question ${n}: what does an index cost?`,
          evidenceConfidence: 0.9,
          assistanceUsed: false,
          ...(pass
            ? {}
            : {
                correctAnswer:
                  "An index speeds up lookups, but every write must also update it.",
              }),
        },
      },
    });
  });
  await recognized.route("**/api/v1/voice/study", async (route) => {
    calls.study++;
    await route.fulfill({
      json: {
        result: {
          conceptId: route.request().postDataJSON().context.conceptId,
          summary: "Remember the write cost.",
          explanation: "## Write cost\nEvery index must be updated on insert.",
          focusPoints: ["Indexes slow writes"],
          corrections: [],
          practiceQuestions: ["Why do indexes slow inserts?"],
          resources: [
            {
              title: "Index write overhead",
              type: "video",
              url: "https://www.youtube.com/results?search_query=index%20write%20overhead",
            },
          ],
        },
      },
    });
  });
  await recognized.goto(base + "/app/review?method=voice-recall");
  await recognized
    .getByLabel("Your answer or corrected transcript", { exact: true })
    .waitFor();
  const reviewsBefore = await workspaceReviews();
  await recognized.locator(".review-privacy summary").click();
  await recognized
    .getByRole("checkbox", {
      name: "Allow Gemini speech processing.",
      exact: false,
    })
    .check();
  const stopsBeforeRecording = (await recognized.evaluate(() => window.__speech))
    .stops;
  await recognized
    .getByRole("button", { name: "Start voice recall", exact: true })
    .click();
  await recognized
    .getByRole("meter", { name: "Microphone input level" })
    .waitFor();
  await recognized.waitForTimeout(1200);
  await recognized
    .getByRole("button", { name: "Stop recording and transcribe", exact: true })
    .click();
  await recognized.waitForFunction(() =>
    document.querySelector("textarea")?.value.includes("An index speeds up"),
  );
  assert.equal(calls.transcribe.length, 1);
  assert.equal(calls.transcribe[0].mimeType, "audio/wav");
  assert.equal(calls.transcribe[0].consent, true);
  assert.ok(calls.transcribe[0].audio.startsWith("UklGR"), "WAV payload");
  assert.ok(
    (await recognized.evaluate(() => window.__speech)).stops >
      stopsBeforeRecording,
    "recording must release the microphone",
  );
  console.log(
    "PASS: Echo records WAV, Gemini transcribes it, transcript is editable and the microphone is released",
  );
  await recognized
    .getByRole("button", { name: "Assess my answer", exact: true })
    .click();
  await recognized.getByText("Not accurate yet.", { exact: true }).waitFor();
  assert.ok(
    (
      await recognized
        .getByRole("region", { name: "Correct answer" })
        .innerText()
    ).includes("every write must also update it"),
  );
  await recognized
    .getByRole("button", { name: "Study this topic", exact: true })
    .click();
  await recognized.getByText("Check yourself aloud", { exact: true }).waitFor();
  assert.ok(
    (
      await recognized
        .getByRole("link", { name: "Index write overhead" })
        .getAttribute("href")
    ).startsWith("https://www.youtube.com/results?"),
  );
  await recognized
    .getByRole("button", { name: "I’ve studied it — try again", exact: true })
    .click();
  assert.equal(await recognized.locator("textarea").inputValue(), "");
  await recognized
    .locator("textarea")
    .fill("An index speeds lookups but every write must update it too.");
  await recognized
    .getByRole("button", { name: "Assess my answer", exact: true })
    .click();
  await recognized.getByText("Accurate recall.", { exact: true }).waitFor();
  assert.equal(
    await workspaceReviews(),
    reviewsBefore,
    "no save before the last question",
  );
  for (const n of [2, 3]) {
    await recognized
      .getByRole("button", { name: "Next question", exact: true })
      .click();
    // The next question is Gemini's follow-up from the previous answer.
    await recognized
      .locator(".recall-question")
      .filter({ hasText: `Follow-up question ${n}` })
      .waitFor();
    assert.ok(
      (await recognized.locator(".recall-session-top").innerText()).includes(
        `Question ${n} of 3`,
      ),
    );
    await recognized.locator("textarea").fill("Indexes cost write time.");
    await recognized
      .getByRole("button", { name: "Assess my answer", exact: true })
      .click();
    await recognized.getByText("Accurate recall.", { exact: true }).waitFor();
  }
  await recognized
    .getByRole("button", { name: "Save review and continue", exact: true })
    .click();
  for (let q = 1; q <= 3; q++) {
    await recognized
      .locator("textarea")
      .fill("It is something about tables.");
    await recognized
      .getByRole("button", { name: "Assess my answer", exact: true })
      .click();
    await recognized.getByText("Not accurate yet.", { exact: true }).waitFor();
    if (q < 3)
      await recognized
        .getByRole("button", { name: "Next question", exact: true })
        .click();
  }
  await recognized
    .getByRole("button", { name: "Save review and continue", exact: true })
    .click();
  // The sample queue may finish on its own after the second topic.
  await recognized.waitForFunction(
    () =>
      document.body.innerText.includes("SESSION COMPLETE") ||
      document.querySelector("textarea")?.value === "",
  );
  if (!(await recognized.getByText("SESSION COMPLETE").count()))
    await recognized
      .getByRole("button", { name: "End session", exact: true })
      .click();
  await recognized.getByText("· Added to progress").waitFor();
  assert.equal(
    await workspaceReviews(),
    reviewsBefore + 2,
    "each topic is saved once, not once per question",
  );
  await recognized
    .getByRole("button", { name: "Restudy weak topics", exact: true })
    .click();
  await recognized
    .getByLabel("Your answer or corrected transcript", { exact: true })
    .waitFor();
  assert.ok((await recognized.locator(".recall-session-top").innerText()).includes("1 of 1"));
  assert.equal(calls.study, 1);
  console.log(
    "PASS: weak recall offers Gemini study material and a retry, accurate recall is added to progress, weak topics can be restudied",
  );
  const quizCalls = [];
  await recognized.route("**/api/v1/voice/quiz", async (route) => {
    const { context } = route.request().postDataJSON();
    quizCalls.push(context.conceptId);
    await route.fulfill({
      json: {
        result: [1, 2, 3].map((n) => ({
          prompt: `Quiz question ${n} on ${context.title}?`,
          options: ["Right answer", "Wrong one", "Wrong two", "Wrong three"],
          correctIndex: 0,
          explanation: `Explanation ${n}.`,
        })),
      },
    });
  });
  await recognized.goto(base + "/app/review?method=quiz");
  await recognized
    .getByRole("checkbox", { name: "Allow Gemini to write", exact: false })
    .first()
    .click(); // the box disappears as soon as Gemini's questions arrive
  const quizReviewsBefore = await workspaceReviews();
  for (const [n, pick] of [
    [1, "Right answer"],
    [2, "Wrong one"],
    [3, "Right answer"],
  ]) {
    await recognized
      .locator(".recall-question")
      .filter({ hasText: `Quiz question ${n}` })
      .waitFor();
    await recognized.getByLabel(pick, { exact: true }).check();
    const started = Date.now();
    await recognized
      .getByRole("button", { name: "Assess my answer", exact: true })
      .click();
    await recognized
      .getByText(pick === "Right answer" ? "Correct." : "Not quite.", {
        exact: true,
      })
      .waitFor();
    assert.ok(Date.now() - started < 1000, "quiz answers are checked instantly");
    if (pick !== "Right answer")
      assert.ok(
        (
          await recognized
            .getByRole("region", { name: "Correct answer" })
            .innerText()
        ).includes("Right answer"),
      );
    if (n < 3)
      await recognized
        .getByRole("button", { name: "Next question", exact: true })
        .click();
  }
  // The next topic's questions were prefetched while this topic was answered.
  assert.ok(quizCalls.length >= 2, "next quiz prefetched");
  await recognized
    .getByRole("button", { name: "Save review and continue", exact: true })
    .click();
  await recognized.waitForFunction(
    () =>
      document.body.innerText.includes("SESSION COMPLETE") ||
      document.querySelector(".quiz-choice.selected") === null,
  );
  assert.equal(await workspaceReviews(), quizReviewsBefore + 1);
  const callsBeforeRevisit = quizCalls.length;
  await recognized.goto(base + "/app/review?method=quiz");
  await recognized.locator(".quiz-choice").first().waitFor();
  assert.ok(
    quizCalls.length <= callsBeforeRevisit + 1,
    "cached quizzes are reused",
  );
  console.log(
    "PASS: quiz has 3+ Gemini questions per topic, instant checking, correct answers shown, prefetch and cache, one save per topic",
  );
  await recognized.goto(base + "/app/settings");
  await recognized
    .getByLabel("Speech language / accent", { exact: true })
    .selectOption("kn-IN");
  await recognized.goto(base + "/app/review?method=voice-recall");
  await recognized
    .locator(".recall-question")
    .filter({ hasText: "ನಿಮ್ಮ ಟಿಪ್ಪಣಿಗಳನ್ನು" })
    .waitFor();
  await recognized.locator(".review-privacy summary").click();
  await recognized
    .getByRole("checkbox", {
      name: "Allow Gemini speech processing.",
      exact: false,
    })
    .check();
  await recognized
    .getByRole("button", { name: "Start voice recall", exact: true })
    .click();
  await recognized
    .getByRole("meter", { name: "Microphone input level" })
    .waitFor();
  await recognized.waitForTimeout(1500);
  await recognized
    .getByRole("button", { name: "Stop recording and transcribe", exact: true })
    .click();
  await recognized.waitForFunction(() =>
    document.querySelector("textarea")?.value.trim().length > 0,
  );
  assert.equal(calls.transcribe.at(-1).language, "kn-IN");
  console.log(
    "PASS: Kannada setting gives a Kannada question and Kannada transcription request",
  );
  await recognized.locator("textarea").fill("");
  const count = (await recognized.evaluate(() => window.__speech)).stops;
  await recognized
    .getByRole("button", { name: "Start voice recall", exact: true })
    .click();
  await recognized
    .getByRole("meter", { name: "Microphone input level" })
    .waitFor();
  await recognized
    .getByRole("button", { name: "End session", exact: true })
    .click();
  assert.ok((await recognized.evaluate(() => window.__speech)).stops > count);
  await supported.close();
  console.log(
    "PASS: mocked speech transcription, editable transcript, actual fake-device audio track cleanup and session-end cleanup",
  );
} catch (e) {
  for (const p of browser.contexts().flatMap((c) => c.pages()))
    console.error(p.url(), (await p.locator("body").innerText()).slice(-3000));
  throw e;
} finally {
  await browser.close();
}
