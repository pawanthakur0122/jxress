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
  await recognized.goto(base + "/app/review?method=voice-recall");
  await recognized
    .getByLabel("Your answer or corrected transcript", { exact: true })
    .waitFor();
  await recognized.locator(".review-privacy summary").click();
  await recognized
    .getByRole("checkbox", {
      name: "Allow browser speech processing.",
      exact: false,
    })
    .check();
  await recognized
    .getByRole("button", { name: "Start microphone", exact: true })
    .click();
  await recognized.waitForFunction(() =>
    document.querySelector("textarea")?.value.includes("An index finds rows"),
  );
  const stopsBefore = (await recognized.evaluate(() => window.__speech)).stops;
  await recognized
    .getByRole("button", { name: "Replay question", exact: true })
    .click();
  assert.ok(
    (await recognized.evaluate(() => window.__speech)).stops > stopsBefore,
    "synthesis must stop recognition and release microphone",
  );
  await recognized
    .getByRole("button", { name: "Start microphone", exact: true })
    .click();
  await recognized.waitForTimeout(200);
  const count = (await recognized.evaluate(() => window.__speech)).stops;
  await recognized
    .getByRole("button", { name: "End session", exact: true })
    .click();
  assert.ok((await recognized.evaluate(() => window.__speech)).stops > count);
  await supported.close();
  console.log(
    "PASS: mocked speech transcription, editable transcript, actual fake-device audio track cleanup, synthesis/recognition exclusion and session-end cleanup",
  );
} catch (e) {
  for (const p of browser.contexts().flatMap((c) => c.pages()))
    console.error(p.url(), (await p.locator("body").innerText()).slice(-3000));
  throw e;
} finally {
  await browser.close();
}
