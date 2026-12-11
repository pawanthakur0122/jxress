// UI/SDK integration with intercepted Supabase HTTP; never contacts a hosted project.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
const artifacts = process.env.CAPTURE_UI ? "/tmp/recall-synapse-ui" : null;
if (artifacts) await mkdir(artifacts, { recursive: true });
const base = process.env.BASE_URL;
const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader"],
});
const context = await browser.newContext();
const errors = [];
const id = "11111111-1111-4111-8111-111111111111";
const user = {
  id,
  aud: "authenticated",
  role: "authenticated",
  email: "student@example.com",
  app_metadata: {},
  user_metadata: {},
  created_at: new Date().toISOString(),
};
const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
const access_token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: id, exp: Math.floor(Date.now() / 1000) + 3600, aud: "authenticated", role: "authenticated" })}.test`;
let workspaceReads = 0;
let row = null,
  injectConflict = false,
  failSaves = false;
let voiceEvaluations = 0,
  failVoiceCompletion = false;
let importRequest,
  importPolls = 0,
  failImport = false;
await context.route("**/*", async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  const respond = (body, status = 200) =>
    route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  if (
    url.origin === new URL(base).origin &&
    url.pathname.startsWith("/api/v1/course-ingestions")
  ) {
    assert.equal(request.headers().authorization, `Bearer ${access_token}`);
    if (url.pathname.endsWith("/config"))
      return respond({ ready: true, textProvider: "browser" });
    if (request.method() === "POST") {
      importRequest = request.postDataJSON();
      importPolls = 0;
      return respond(
        {
          id: "test-job",
          status: "processing",
          stage: "Starting concept extraction",
        },
        202,
      );
    }
    if (failImport)
      return respond({
        id: "test-job",
        status: "failed",
        stage: "Processing failed",
        error: "The AI service returned an unusable answer. Please try again.",
      });
    if (++importPolls === 1)
      return respond({
        id: "test-job",
        status: "processing",
        stage: "Finding concepts and dependencies with Gemini",
      });
    return respond({
      id: "test-job",
      status: "ready",
      stage: "Map ready",
      result: {
        concepts: [
          {
            key: "indexing",
            label: "Database Indexing",
            summary: "Indexes locate rows without a table scan.",
            parentKey: null,
          },
          {
            key: "btree",
            label: "B-tree Indexes",
            summary: "B-tree indexes support range queries.",
            parentKey: "indexing",
          },
          {
            key: "optimization",
            label: "Query Optimization",
            summary: "The optimizer chooses query plans.",
            parentKey: null,
          },
        ],
        dependencies: [
          { from: "indexing", to: "optimization", type: "prerequisite" },
        ],
        industrySkills: [
          "SQL",
          "Query Optimization",
          "Index Design",
          "Data Modeling",
        ],
        skillsSummary: "Useful database skills.",
        links: [
          {
            sourceCourseId: importRequest.courseId,
            targetCourseId: row.document.courses[0].id,
            sharedConceptIds: ["btree", row.document.concepts[0].id],
            description: "Shared database indexing.",
          },
        ],
        warnings: [],
        model: "test-model",
        sourceChars: importRequest.sources.map((s) => s.text).join("\n\n")
          .length,
        usedChars: 400,
      },
    });
  }
  if (
    url.origin === new URL(base).origin &&
    url.pathname === "/api/v1/voice/conversation/evaluate"
  ) {
    assert.equal(request.headers().authorization, `Bearer ${access_token}`);
    const body = request.postDataJSON();
    assert.equal(body.context.category, "exam");
    voiceEvaluations++;
    return respond({
      result: {
        feedback: "Complete source-backed conversation.",
        topics: [
          {
            conceptId: body.context.topics[0].conceptId,
            answer: body.transcript,
            assessment: {
              method: "gemini",
              score: 1,
              covered: ["Fast lookup", "Write overhead"],
              missing: [],
              misconceptions: [],
              feedback: "Complete source-backed explanation.",
              followUp: "",
              evidenceConfidence: 0.95,
              assistanceUsed: false,
            },
          },
        ],
      },
    });
  }

  if (url.origin === new URL(base).origin) return route.continue();
  if (url.origin !== "https://recall-test.supabase.co") return route.abort();
  if (url.pathname === "/auth/v1/token")
    return respond({
      access_token,
      refresh_token: "test-refresh",
      expires_in: 3600,
      token_type: "bearer",
      user,
    });
  if (url.pathname === "/auth/v1/user") return respond(user);
  if (url.pathname === "/auth/v1/logout") return respond({});
  if (
    url.pathname.startsWith("/rest/v1/") &&
    request.headers().authorization !== `Bearer ${access_token}`
  )
    return respond({ message: "Missing user token" }, 401);
  if (url.pathname === "/rest/v1/workspaces") {
    if (request.method() === "DELETE") {
      row = null;
      return respond(null);
    }
    workspaceReads++;
    return respond(row ? [row] : []);
  }
  if (url.pathname === "/rest/v1/rpc/save_workspace") {
    if (failSaves)
      return respond({ message: "Simulated database unavailable" }, 503);
    const body = request.postDataJSON();
    if (
      failVoiceCompletion &&
      body.p_document.voiceSessions?.at(-1)?.status === "completed"
    )
      return respond({ message: "Simulated completion unavailable" }, 503);
    if (injectConflict && row) {
      injectConflict = false;
      row.document.preferences.goal = "Concurrent edit from another device";
      row.revision++;
      return respond(false);
    }
    if (
      (!row && body.p_expected_revision === -1) ||
      row?.revision === body.p_expected_revision
    ) {
      row = { document: body.p_document, revision: row ? row.revision + 1 : 0 };
      return respond(true);
    }
    return respond(false);
  }
  throw new Error(
    `Unexpected Supabase request: ${request.method()} ${url.pathname}`,
  );
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
page.on("pageerror", (error) => errors.push(error.message));
async function login() {
  await page.goto(`${base}/login`);
  await page.getByLabel("Email", { exact: true }).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL("**/app/home");
}
try {
  await login();
  await page
    .getByRole("button", { name: "College examinations", exact: false })
    .click();
  await page
    .getByRole("link", { name: "Add your first notes", exact: true })
    .click();
  await page
    .getByRole("link", { name: "Paste notes or add concepts manually instead" })
    .click();
  await page.getByLabel("New course name", { exact: true }).fill("Cloud notes");
  await page
    .getByLabel("Notes or editable transcript", { exact: true })
    .fill(
      "# Database indexing\nAn index locates rows without scanning the whole table. B-tree indexes support range queries. Indexes consume storage and slow inserts.",
    );
  await page
    .getByRole("button", { name: "Preview concepts", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm and save concepts", exact: true })
    .click();
  await page.waitForURL("**/app/map");
  assert.equal(row.document.concepts.length, 1);
  assert.equal(row.document.id, id);
  await page.reload();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await page.locator(".concept-row").first().waitFor();
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("recall.device-session")),
    null,
  );
  console.log(
    "PASS: Supabase SDK login, authenticated persistence, note import, session restore, direct map route",
  );

  await page.goto(`${base}/app/upload`);
  await page
    .getByLabel("Course name", { exact: true })
    .fill("Imported databases");
  await page.getByLabel("Semester (optional)").fill("1st");
  await page.getByLabel("Course files", { exact: true }).setInputFiles([
    {
      name: "one.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "Database indexing locates rows without a table scan. Indexes need extra storage. B-tree indexes keep keys sorted and support range queries. Query optimization chooses an efficient query plan and benefits from indexes.",
      ),
    },
    {
      name: "two.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(
        "Index maintenance adds work to writes. Query planners estimate the costs of using indexes. Related courses also cover tree search algorithms.",
      ),
    },
  ]);
  await page.getByRole("button", { name: "Build my map", exact: true }).click();
  await page.waitForURL("**/app/map");
  assert.equal(importRequest.sources.length, 2);
  assert.equal(importRequest.sources[0].name, "one.txt");
  const imported = row.document.courses.find(
    (c) => c.name === "Imported databases",
  );
  assert.equal(imported.status, "ready");
  assert.equal(imported.semester, "1st");
  assert.equal(imported.industrySkills.length, 4);
  assert.equal(row.document.concepts.length, 4);
  assert.deepEqual(row.document.edges.map((e) => e.relationType).sort(), [
    "cross-course",
    "prerequisite",
    "subconcept",
  ]);
  assert.ok(
    row.document.concepts
      .filter((c) => c.courseId === imported.id)
      .every((c) => c.confidence === null),
  );
  await page.reload();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await page
    .locator(".concept-row")
    .filter({ hasText: "Query Optimization" })
    .waitFor();
  console.log(
    "PASS: multi-file course upload, processing/polling, AI graph hierarchy, skills, cross-course links and Supabase reload",
  );

  failImport = true;
  await page.goto(`${base}/app/upload`);
  await page.getByLabel("Course name", { exact: true }).waitFor();
  assert.equal(
    await page.getByText("adapted from", { exact: false }).count(),
    0,
    "no Synapse credit line on the upload page",
  );
  await page.getByLabel("Course name", { exact: true }).fill("Failed import");
  await page.getByLabel("Course files", { exact: true }).setInputFiles({
    name: "fail.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "Notes about indexing, query plans, and sorted trees. ".repeat(8),
    ),
  });
  await page.getByRole("button", { name: "Build my map", exact: true }).click();
  await page
    .getByRole("alert")
    .filter({ hasText: "unusable answer" })
    .waitFor();
  // A failed upload leaves nothing behind: no course, no saved files, no substitute graph.
  assert.equal(
    row.document.courses.some((c) => c.name === "Failed import"),
    false,
  );
  assert.equal(row.document.concepts.length, 4);
  failImport = false;
  assert.equal(await page.getByText("Failed imports").count(), 0);
  console.log(
    "PASS: failed Gemini processing is removed and does not insert a substitute graph",
  );

  // Trying again uses the same form: the name and files are still there.
  const courseCount = row.document.courses.length;
  const sourceCount = row.document.sources.length;
  await page.getByRole("button", { name: "Build my map", exact: true }).click();
  await page.waitForURL("**/app/map");
  const retried = row.document.courses.filter((c) => c.name === "Failed import");
  assert.equal(retried.length, 1);
  assert.equal(retried[0].status, "ready");
  assert.equal(retried[0].error, null);
  assert.equal(row.document.courses.length, courseCount + 1);
  assert.equal(row.document.sources.length, sourceCount + 1);
  assert.equal(row.document.concepts.length, 7);
  console.log(
    "PASS: trying a failed upload again creates one course with its files, and no duplicates",
  );

  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.locator(".graph-wrap canvas").waitFor();
  await page.waitForFunction(() => window.__synapseGraph?.settled());
  await page.waitForTimeout(500); // Let the original renderer's 450ms fit animation finish.
  const beforeNavigation = await page.evaluate(() => {
    window.__mapCanvasBeforeNavigation =
      document.querySelector(".graph-wrap canvas");
    return window.__synapseGraph.camera();
  });
  if (artifacts)
    await page.screenshot({
      path: `${artifacts}/knowledge-map-desktop.png`,
      fullPage: true,
    });
  const readsBeforeNavigation = workspaceReads;
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
  await page.getByRole("link", { name: "Knowledge Map", exact: true }).click();
  await page.locator(".graph-wrap canvas").waitFor();
  assert.equal(
    await page.evaluate(
      () =>
        document.querySelector(".graph-wrap canvas") ===
        window.__mapCanvasBeforeNavigation,
    ),
    true,
  );
  assert.deepEqual(
    await page.evaluate(() => window.__synapseGraph.camera()),
    beforeNavigation,
  );
  assert.equal(workspaceReads, readsBeforeNavigation);
  console.log(
    "PASS: navigating away and back keeps the same graph canvas and camera with no workspace refetch",
  );

  injectConflict = true;
  await page.evaluate(async () => {
    const { mutate } = await import("/src/local/store.ts");
    await mutate((ws) => {
      ws.preferences.dailyMinutes = 37;
    });
  });
  assert.equal(row.document.preferences.dailyMinutes, 37);
  assert.equal(
    row.document.preferences.goal,
    "Concurrent edit from another device",
  );
  failSaves = true;
  const failure = await page.evaluate(async () => {
    const { mutate } = await import("/src/local/store.ts");
    try {
      await mutate((ws) => {
        ws.preferences.dailyMinutes = 99;
      });
    } catch (e) {
      return e.message;
    }
  });
  assert.match(failure, /not saved/);
  assert.equal(row.document.preferences.dailyMinutes, 37);
  failSaves = false;
  console.log(
    "PASS: concurrent save retry preserves other-device changes; failed writes are rejected",
  );

  // Final assessment is requested once; database retries must not regrade or duplicate evidence.
  await page.goto(`${base}/app/voice`);
  await page.locator('input[name="voice-category"][value="exam"]').check();
  await page
    .getByLabel("Uploaded subject", { exact: true })
    .selectOption(row.document.courses[0].id);
  const voiceBoxes = page.locator(".voice-topic-options input");
  for (let i = 0; i < (await voiceBoxes.count()); i++)
    await voiceBoxes.nth(i).setChecked(i === 0);
  await page
    .getByRole("button", { name: "Begin practice", exact: true })
    .click();
  await page
    .getByRole("checkbox", { name: /I allow my selected notes/ })
    .check();
  const practiceId = row.document.voiceSessions.at(-1).id,
    reviewsBeforeVoice = row.document.reviews.length;
  await page
    .getByLabel("Your answer or corrected transcript", { exact: true })
    .fill(
      "An index finds rows quickly, uses extra storage and adds overhead to writes.",
    );
  failSaves = true;
  await page
    .getByRole("button", { name: "Stop conversation", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Retry saving results", exact: true })
    .waitFor();
  assert.equal(row.document.reviews.length, reviewsBeforeVoice);
  assert.equal(row.document.voiceSessions.at(-1).topics.length, 0);
  failSaves = false;
  injectConflict = true;
  failVoiceCompletion = true;
  await page
    .getByRole("button", { name: "Retry saving results", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Retry saving results", exact: true })
    .waitFor();
  assert.equal(voiceEvaluations, 1);
  assert.equal(row.document.reviews.length, reviewsBeforeVoice + 1);
  assert.equal(row.document.voiceSessions.at(-1).topics[0].attempts, 1);
  assert.equal(row.document.voiceSessions.at(-1).status, "in-progress");
  failVoiceCompletion = false;
  await page
    .getByRole("button", { name: "Retry saving results", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Your conversation results", exact: true })
    .waitFor();
  assert.equal(voiceEvaluations, 1);
  assert.equal(row.document.reviews.length, reviewsBeforeVoice + 1);
  assert.equal(row.document.voiceSessions.at(-1).status, "completed");
  assert.equal(row.document.voiceSessions.at(-1).confusionChecked, false);
  await page.goto(`${base}/app/progress`);
  await page
    .locator(".voice-practice-report")
    .first()
    .getByText("100%", { exact: true })
    .first()
    .waitFor();
  await page.reload();
  await page
    .locator(".voice-practice-report")
    .first()
    .getByText("100%", { exact: true })
    .first()
    .waitFor();
  assert.equal(row.document.voiceSessions.at(-1).id, practiceId);
  console.log(
    "PASS: authenticated final conversation assessment, save/conflict/completion retries without regrading or duplicate evidence, saved Supabase Progress report",
  );

  await page
    .getByRole("button", { name: "Leave workspace", exact: true })
    .click();
  await page.goto(`${base}/app/map`);
  await page.waitForURL("**/login");
  await login();
  assert.equal(row.document.concepts.length, 7);
  assert.deepEqual(errors, []);
  console.log(
    "PASS: sign-out protects app routes, sign-in restores saved workspace, no browser errors",
  );
  if (artifacts) {
    await page.goto(`${base}/app/upload`);
    await page
      .getByRole("button", { name: "Build my map", exact: true })
      .waitFor();
    await page.getByLabel("Course files", { exact: true }).setInputFiles({
      name: "Module 1 — C programming.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.7\nScreenshot fixture only"),
    });
    await page.screenshot({
      path: `${artifacts}/upload-desktop.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .getByRole("button", { name: "Build my map", exact: true })
      .waitFor();
    await page.screenshot({
      path: `${artifacts}/upload-mobile.png`,
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      true,
    );
    await page.goto(`${base}/app/map`);
    await page.locator(".graph-wrap canvas").waitFor();
    await page.waitForFunction(() => window.__synapseGraph?.settled());
    await page.waitForTimeout(500);
    await page.screenshot({
      path: `${artifacts}/knowledge-map-mobile.png`,
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      true,
    );
    assert.deepEqual(errors, []);
    console.log(
      `PASS: desktop/mobile screenshots and no overflow; artifacts at ${artifacts}`,
    );
  }
} finally {
  await browser.close();
}
