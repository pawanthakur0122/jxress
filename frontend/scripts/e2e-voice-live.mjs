import assert from "node:assert/strict";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
const base = process.env.BASE_URL;
const browser = await chromium.launch({
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
const examples = {
  "en-IN":
    "An index finds rows faster and uses storage and extra work on writes.",
  "hi-IN": "इंडेक्स पंक्तियाँ जल्दी खोजता है लेकिन जगह लगती है और लिखने का काम बढ़ता है।",
  "kn-IN": "ಇಂಡೆಕ್ಸ್ ಸಾಲುಗಳನ್ನು ಬೇಗ ಹುಡುಕುತ್ತದೆ ಆದರೆ ಸಂಗ್ರಹಣೆ ಮತ್ತು ಬರೆಯುವ ಕೆಲಸ ಹೆಚ್ಚುತ್ತದೆ.",
  "te-IN": "ఇండెక్స్ వరుసలను త్వరగా కనుగొంటుంది కానీ నిల్వ మరియు రాయడంలో పని పెరుగుతుంది.",
};
let page;
try {
  const context = await browser.newContext({ permissions: ["microphone"] });
  await context.addInitScript(() => {
    window.__tracks = [];
    const original = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = async (c) => {
      const stream = await original(c);
      window.__tracks.push(...stream.getTracks());
      return stream;
    };
  });
  let socket,
    chunks = 0,
    evaluations = 0,
    sessions = 0,
    failEvaluation = false,
    questionsOnly = false,
    tail = "",
    lastContext,
    submitted = [],
    clientMessages = [];
  const reply = (text) =>
    socket.send(
      JSON.stringify({
        serverContent: {
          outputTranscription: { text, finished: true },
          modelTurn: {
            parts: [
              {
                inlineData: {
                  data: Buffer.alloc(4800).toString("base64"),
                  mimeType: "audio/pcm;rate=24000",
                },
              },
            ],
          },
          turnComplete: true,
        },
      }),
    );
  const user = (text) =>
    socket.send(
      JSON.stringify({
        serverContent: { inputTranscription: { text, finished: true } },
      }),
    );
  await context.route("**/api/v1/voice/session", async (route) => {
    const body = route.request().postDataJSON();
    assert.equal(body.consent, true);
    assert.ok(body.context.category);
    assert.ok(body.context.topics.length);
    lastContext = body.context;
    sessions++;
    await route.fulfill({
      json: {
        token: "auth_tokens/conversation-test",
        model: "gemini-3.8-live",
        inputMode: "conversation",
        maxDurationSeconds: 300,
        expiresAt: new Date(Date.now() + 60000).toISOString(),
      },
    });
  });
  await context.route(
    "**/api/v1/voice/conversation/evaluate",
    async (route) => {
      const body = route.request().postDataJSON();
      submitted.push(body);
      evaluations++;
      assert.ok(body.context.topics.length);
      assert.ok(body.transcript.length > 3);
      if (failEvaluation)
        return route.fulfill({
          status: 503,
          json: {
            message:
              "Gemini is temporarily unavailable. Your conversation is kept.",
          },
        });
      const lines = body.transcript.split("\n").filter(Boolean);
      const assessed = questionsOnly
        ? []
        : body.context.topics
            .slice(0, Math.min(2, lines.length))
            .map((topic, i) => ({
              conceptId: topic.conceptId,
              answer:
                i === 0
                  ? lines[0]
                  : (lines.find((l) => l.includes("transaction")) ??
                    lines.at(-1)),
              assessment: {
                method: "gemini",
                score: i === 0 ? 1 : 0.4,
                covered: [i === 0 ? "Index lookup" : "Grouping changes"],
                missing: i === 0 ? [] : ["Isolation"],
                misconceptions: [],
                feedback: "Assessment based on learner explanations.",
                followUp: "",
                evidenceConfidence: 0.95,
                assistanceUsed: true,
              },
            }));
      await route.fulfill({
        json: {
          result: {
            feedback: questionsOnly
              ? "You asked for an explanation but did not yet explain the concept yourself."
              : "Your indexing explanation was strong; revisit transaction isolation.",
            topics: assessed,
          },
        },
      });
    },
  );
  await context.route("**/api/v1/voice/evaluate", () => {
    throw new Error("Per-answer evaluation must never run during conversation");
  });
  await context.route("**/api/v1/voice/closing", () => {
    throw new Error(
      "Stop must evaluate directly without a mandatory confusion check",
    );
  });
  await context.routeWebSocket(/generativelanguage\.googleapis\.com/, (ws) => {
    socket = ws;
    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.setup) ws.send(JSON.stringify({ setupComplete: {} }));
      if (msg.clientContent) {
        const text = msg.clientContent.turns?.[0]?.parts?.[0]?.text ?? "";
        clientMessages.push(text);
        reply(
          text.startsWith("Start the spoken")
            ? "What is an index and what are its tradeoffs?"
            : text.startsWith("Continue our existing")
              ? "Let us continue where we left off."
              : "An index needs extra storage for the search structure. What happens during a write?",
        );
      }
      if (msg.realtimeInput?.audio || msg.realtimeInput?.mediaChunks) chunks++;
      assert.equal(msg.realtimeInput?.activityStart, undefined);
      assert.equal(msg.realtimeInput?.activityEnd, undefined);
      if (msg.realtimeInput?.audioStreamEnd) {
        const late = tail;
        tail = "";
        setTimeout(() => {
          if (late) user(late);
          reply("That completes our discussion.");
        }, 900);
      }
    });
  });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(base + "/login");
  await page
    .getByRole("button", { name: "Explore interactive demo", exact: true })
    .click();
  await page.waitForURL("**/app/home");
  async function begin(count = 2) {
    await page.goto(base + "/app/voice");
    assert.equal(
      await page.getByLabel("Conversation language", { exact: true }).count(),
      0,
    );
    await page
      .locator('input[name="voice-category"][value="interview"]')
      .check();
    await page
      .getByLabel("Uploaded subject", { exact: true })
      .selectOption({ label: "Database Management Systems" });
    const boxes = page.locator(".voice-topic-options input");
    for (let i = 0; i < (await boxes.count()); i++)
      await boxes.nth(i).setChecked(i < count);
    await page
      .getByRole("button", { name: "Begin practice", exact: true })
      .click();
    await page
      .getByRole("checkbox", { name: /I allow my selected notes/ })
      .check();
  }
  async function start() {
    await page
      .getByRole("button", { name: "Start conversation", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Pause microphone", exact: true })
      .waitFor();
  }
  for (const [code, text] of Object.entries(examples)) {
    await page.evaluate(async (code) => {
      const { mutate } = await import("/src/local/store.ts");
      await mutate((ws) => {
        ws.preferences.language = code;
      });
    }, code);
    await begin();
    await start();
    const before = evaluations;
    user(text);
    reply(
      "You described the lookup benefit correctly. What is the cost of an index?",
    );
    await page
      .getByRole("log")
      .getByText(
        "You described the lookup benefit correctly. What is the cost of an index?",
        { exact: true },
      )
      .waitFor();
    user("Why is storage needed?");
    reply(
      "An index maintains a separate search structure, so it needs extra storage.",
    );
    await page
      .getByRole("log")
      .getByText(
        "An index maintains a separate search structure, so it needs extra storage.",
        { exact: true },
      )
      .waitFor();
    user("A transaction groups changes together.");
    reply(
      "Yes, a transaction groups changes. How does isolation affect concurrent transactions?",
    );
    await page.waitForTimeout(2200);
    assert.equal(
      evaluations,
      before,
      "natural speech turns and correct answers must not trigger evaluation",
    );
    assert.ok(
      await page.evaluate(() =>
        window.__tracks.some((t) => t.readyState === "live"),
      ),
      "microphone must remain active across replies",
    );
    const during = await page.evaluate(async () => {
      const { snapshot } = await import("/src/local/store.ts");
      return (await snapshot()).voiceSessions.at(-1);
    });
    assert.equal(during.topics.length, 0);
    assert.equal(during.status, "in-progress");
    tail = "Durability keeps committed changes after a crash.";
    await page
      .getByRole("button", { name: "Stop conversation", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "Your conversation results", exact: true })
      .waitFor();
    assert.equal(evaluations, before + 1);
    assert.equal(await page.locator(".voice-report-score").innerText(), "70%");
    const sent = submitted.at(-1);
    assert.ok(sent.transcript.includes(text));
    assert.ok(sent.transcript.includes("Why is storage needed?"));
    assert.ok(sent.transcript.includes("Durability keeps committed changes"));
    assert.ok(
      sent.turns.some(
        (t) =>
          t.role === "assistant" &&
          t.text.includes("separate search structure"),
      ),
    );
    assert.equal(
      sent.transcript.includes(
        "An index maintains a separate search structure",
      ),
      false,
      "assistant words must not become learner evidence",
    );
    assert.ok(
      await page.evaluate(() =>
        window.__tracks.every((t) => t.readyState === "ended"),
      ),
    );
    const saved = await page.evaluate(async () => {
      const { snapshot } = await import("/src/local/store.ts");
      return (await snapshot()).voiceSessions.at(-1);
    });
    assert.equal(saved.status, "completed");
    assert.equal(saved.topics.length, 2);
    assert.equal(saved.confusionChecked, false);
  }
  assert.equal(sessions, 4);
  assert.ok(chunks > 0);
  console.log(
    "PASS: four languages, continuous question/answer/clarification turns, microphone stays live, no grading until Stop, delayed words included, final source-based topic report and track cleanup",
  );
  await begin(1);
  await start();
  const beforeText = evaluations;
  await page
    .getByLabel("Message to Gemini", { exact: true })
    .fill("Can you explain why writes are slower?");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await page
    .getByRole("log")
    .getByText(
      "An index needs extra storage for the search structure. What happens during a write?",
      { exact: true },
    )
    .waitFor();
  assert.equal(evaluations, beforeText);
  user("I understand now: maintaining the index adds work to writes.");
  socket.send(JSON.stringify({ serverContent: { interrupted: true } }));
  await page
    .getByRole("button", { name: "Pause microphone", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Resume microphone", exact: true })
    .waitFor();
  assert.equal(evaluations, beforeText, "pause must not evaluate");
  await page
    .getByRole("button", { name: "Resume microphone", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Pause microphone", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Stop conversation", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Your conversation results", exact: true })
    .waitFor();
  assert.equal(evaluations, beforeText + 1);
  console.log(
    "PASS: typed questions receive spoken replies, interruption and pause/resume retain conversation, evaluation only on Stop",
  );
  // The assessed conversation counts towards today's review streak, and survives a reload.
  await page.goto(base + "/app/progress");
  await page.locator('.streak-day.is-today:not([data-level="0"])').waitFor();
  await page.reload();
  await page.locator('.streak-day.is-today:not([data-level="0"])').waitFor();
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  assert.deepEqual(
    axe.violations.map((v) => v.id),
    [],
  );
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  questionsOnly = true;
  await begin(1);
  await start();
  user("What is an index?");
  reply(
    "An index is a search structure. Can you explain the idea in your own words?",
  );
  await page
    .getByRole("button", { name: "Stop conversation", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Your conversation results", exact: true })
    .waitFor();
  assert.equal(
    await page.locator(".voice-report-score").innerText(),
    "Not assessed",
  );
  questionsOnly = false;
  console.log(
    "PASS: clarification-only conversation produces no fabricated understanding score; Progress persists and is accessible on mobile",
  );
  failEvaluation = true;
  await begin(1);
  await page.getByText("Your transcript", { exact: false }).click();
  await page
    .getByLabel("Your answer or corrected transcript", { exact: true })
    .fill(examples["en-IN"]);
  await page
    .getByRole("button", { name: "Stop conversation", exact: true })
    .click();
  await page
    .getByRole("alert")
    .getByText("Gemini is temporarily unavailable.", { exact: false })
    .waitFor();
  assert.equal(
    await page
      .getByLabel("Your answer or corrected transcript", { exact: true })
      .inputValue(),
    examples["en-IN"],
  );
  failEvaluation = false;
  await page
    .getByRole("button", { name: "Retry evaluation", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Your conversation results", exact: true })
    .waitFor();
  console.log(
    "PASS: failed final evaluation keeps the transcript and can be retried",
  );
  // Exam preparation asks the exact questions saved from the learner's exam papers first.
  const target = await page.evaluate(async () => {
    const { mutate } = await import("/src/local/store.ts");
    return mutate((ws) => {
      ws.preferences.language = "en-IN";
      const course = ws.courses.find(
        (c) => c.name === "Database Management Systems",
      );
      const concept = ws.concepts.filter((c) => c.courseId === course.id)[2];
      const q = (id, text, year, marks, confirmed = true) => ({
        id,
        text,
        conceptId: concept.id,
        confidence: confirmed ? 1 : 0.4,
        confirmed,
        year,
        marks,
        source: `DBMS end-sem ${year}`,
      });
      ws.questions.push(
        q(
          "pq-old",
          "Q2 (a) Explain normalisation up to 3NF with an example.",
          2024,
          10,
        ),
        q("pq-new", "Define functional dependency.", 2025, 5),
        q("pq-guess", "An unconfirmed suggestion.", 2025, 5, false),
      );
      return { id: concept.id, label: concept.label };
    });
  });
  const paperOrder = [
    "Define functional dependency.",
    "Q2 (a) Explain normalisation up to 3NF with an example.",
  ];
  async function practise(url, category) {
    await page.goto(base + url);
    if (category)
      await page
        .locator(`input[name="voice-category"][value="${category}"]`)
        .check();
    if (!url.includes("concepts=")) {
      await page
        .getByLabel("Uploaded subject", { exact: true })
        .selectOption({ label: "Database Management Systems" });
      const boxes = page.locator(".voice-topic-options label");
      for (let i = 0; i < (await boxes.count()); i++)
        await boxes
          .nth(i)
          .locator("input")
          .setChecked(
            (await boxes.nth(i).innerText()).startsWith(target.label),
          );
    }
    await page
      .getByRole("button", { name: "Begin practice", exact: true })
      .click();
    await page
      .getByRole("checkbox", { name: /I allow my selected notes/ })
      .check();
    await start();
    const sent = lastContext;
    await page
      .getByRole("button", { name: "Stop conversation", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "Your conversation results", exact: true })
      .waitFor();
    return sent;
  }
  await page.goto(base + "/app/voice");
  await page.locator('input[name="voice-category"][value="exam"]').check();
  await page
    .getByLabel("Uploaded subject", { exact: true })
    .selectOption({ label: "Database Management Systems" });
  const firstTopic = page.locator(".voice-topic-options label").first();
  const labels = page.locator(".voice-topic-options label");
  const tagged = [];
  for (let i = 0; i < (await labels.count()); i++)
    tagged.push((await labels.nth(i).locator(".voice-paper-tag").count()) > 0);
  assert.ok(
    tagged.indexOf(false) === -1 ||
      !tagged.slice(tagged.indexOf(false)).includes(true),
    "topics with paper questions are listed first",
  );
  const targetTopic = labels.filter({ hasText: target.label });
  await targetTopic
    .getByText("2 exam paper questions", { exact: true })
    .waitFor();
  assert.ok(
    await targetTopic.locator("input").isChecked(),
    "and chosen by default",
  );
  let sent = await practise("/app/voice", "exam");
  assert.equal(sent.category, "exam");
  assert.equal(sent.topics.length, 1);
  assert.deepEqual(sent.topics[0].paperQuestions, paperOrder);
  assert.equal(sent.topics[0].question, paperOrder[0]);
  assert.equal(sent.question, paperOrder[0]);
  assert.equal(
    sent.paperQuestions,
    undefined,
    "only topics carry paper questions",
  );
  // "Practise aloud" on a particular question starts with that question.
  sent = await practise(
    `/app/voice?category=exam&concepts=${target.id}&question=pq-old`,
  );
  assert.deepEqual(sent.topics[0].paperQuestions, [...paperOrder].reverse());
  assert.equal(sent.question, paperOrder[1]);
  // Other categories are unchanged.
  sent = await practise("/app/voice", "viva");
  assert.equal(sent.topics[0].paperQuestions, undefined);
  assert.ok(!paperOrder.includes(sent.topics[0].question));
  console.log(
    "PASS: Exam preparation sends the exact saved paper questions first, newest paper first, and other categories are unchanged",
  );
  await begin(1);
  await page.evaluate(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = async (c) => {
      await new Promise((r) => setTimeout(r, 400));
      return original(c);
    };
  });
  const beforeCancel = sessions;
  await page
    .getByRole("button", { name: "Start conversation", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Cancel connection", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      window.__tracks.length > 0 &&
      window.__tracks.every((t) => t.readyState === "ended"),
  );
  assert.equal(sessions, beforeCancel);
  await context.close();
  const denied = await browser.newContext();
  await denied.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("Denied", "NotAllowedError");
    };
  });
  const p = await denied.newPage();
  await p.goto(base + "/login");
  await p
    .getByRole("button", { name: "Explore interactive demo", exact: true })
    .click();
  await p.waitForURL("**/app/home");
  await p.goto(base + "/app/voice");
  await p.locator('input[value="exam"]').check();
  await p
    .getByLabel("Uploaded subject", { exact: true })
    .selectOption({ label: "Database Management Systems" });
  await p.getByRole("button", { name: "Begin practice", exact: true }).click();
  await p.getByRole("checkbox", { name: /I allow my selected notes/ }).check();
  await p
    .getByRole("button", { name: "Start conversation", exact: true })
    .click();
  await p
    .getByText("Microphone permission was denied.", { exact: false })
    .waitFor();
  assert.equal(
    await p
      .getByLabel("Your answer or corrected transcript", { exact: true })
      .isEnabled(),
    true,
  );
  await denied.close();
  console.log(
    "PASS: cancelled and denied permission release audio resources and leave a typed fallback",
  );
} catch (e) {
  if (page && !page.isClosed())
    console.error((await page.locator("body").innerText()).slice(-5000));
  throw e;
} finally {
  await browser.close();
}
