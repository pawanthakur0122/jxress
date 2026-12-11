import assert from "node:assert/strict";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
const base = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  colorScheme: "light",
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
try {
  await page.goto(base + "/");
  let result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  assert.deepEqual(
    result.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.map((n) => n.target),
    })),
    [],
    "landing accessibility",
  );
  assert.doesNotMatch(
    await page.locator("body").innerText(),
    /synapse|ojas patil/i,
    "landing shows no Synapse credit",
  );
  await page
    .getByRole("button", { name: "Explore interactive demo", exact: true })
    .click();
  await page.waitForURL("**/app/home");
  await page.locator(".memory-overview").waitFor();
  for (const route of [
    "/app/home",
    "/app/map",
    "/app/exams",
    "/app/review",
    "/app/ask",
    "/app/capture",
    "/app/upload",
    "/app/notes",
    "/app/voice",
    "/app/library",
    "/app/progress",
    "/app/settings",
  ]) {
    await page.goto(base + route);
    await page.locator(".feature-page").first().waitFor();
    if (route === "/app/map") {
      await page.locator(".graph-wrap canvas").waitFor();
    }
    result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    assert.deepEqual(
      result.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        nodes: v.nodes.map((n) => n.target),
      })),
      [],
      route + " accessibility",
    );
    assert.doesNotMatch(
      await page.locator("body").innerText(),
      /synapse|ojas patil/i,
      route + " shows no Synapse credit",
    );
  }
  await page.goto(base + "/app/map");
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("button", { name: "Use 3D map", exact: true }).click();
  await page.locator(".map-three canvas").waitFor();
  await page.goto(base + "/app/settings");
  await page.getByRole("heading", { name: "Settings", exact: true }).waitFor();
  await page.keyboard.press("Control+k");
  await page.getByRole("dialog", { name: "Command palette" }).waitFor();
  result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  assert.deepEqual(
    result.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => ({
        target: n.target,
        summary: n.failureSummary,
      })),
    })),
    [],
    "command dialog accessibility",
  );
  await page.keyboard.press("Escape");
  await page
    .locator(".sidebar-theme")
    .getByRole("button", { name: "Switch to dark mode" })
    .click();
  await page.setViewportSize({ width: 390, height: 844 });
  result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  assert.deepEqual(
    result.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    })),
    [],
    "mobile dark accessibility",
  );
  console.log(
    "PASS: axe WCAG A/AA checks on landing, workspace routes, command dialog and mobile dark mode; working Three.js canvas",
  );
} finally {
  await browser.close();
}
