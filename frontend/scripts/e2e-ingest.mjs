import assert from "node:assert/strict";
import { chromium } from "playwright";
const base = process.env.BASE_URL ?? "http://127.0.0.1:5173";
function pdf(text) {
  const stream = `BT /F1 12 Tf 40 740 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let output = "%PDF-1.4\n",
    offsets = [0];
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
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.setDefaultTimeout(15000);
try {
  await page.goto(base + "/login");
  await page
    .getByRole("button", { name: "Continue on this device", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Technical learning", exact: false })
    .click();
  await page
    .getByRole("link", { name: "Add your first notes", exact: true })
    .click();
  await page
    .getByRole("link", { name: "Paste notes or add concepts manually instead" })
    .click();
  await page
    .getByLabel("New course name", { exact: true })
    .fill("PDF extraction test");
  const files = page.getByLabel("Or import notes", { exact: true });
  await files.setInputFiles({
    name: "bad.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("This is not a PDF."),
  });
  await page
    .getByRole("alert")
    .filter({ hasText: "valid PDF header" })
    .waitFor();
  await files.setInputFiles({
    name: "bad.png",
    mimeType: "image/png",
    buffer: Buffer.from("This is not an image."),
  });
  await page
    .getByRole("alert")
    .filter({ hasText: "do not match its file type" })
    .waitFor();
  await files.setInputFiles({
    name: "indexing.pdf",
    mimeType: "application/pdf",
    buffer: pdf(
      "Database indexing is a search structure that avoids a full table scan. Indexes add storage and write costs.",
    ),
  });
  await page.locator(".capture-preview .capture-candidate").first().waitFor();
  assert.match(
    await page.locator(".capture-preview textarea").first().inputValue(),
    /avoids a full table scan/,
  );
  await page
    .getByRole("button", { name: "Confirm and save concepts", exact: true })
    .click();
  await page.waitForURL("**/app/map");
  await page.getByRole("button", { name: "List", exact: true }).click();
  await page.locator(".concept-row").first().click();
  await page.getByText("indexing.pdf, p. 1", { exact: false }).waitFor();
  console.log(
    "PASS: invalid file signatures rejected, real PDF.js text extraction, page provenance and confirmed import on mobile",
  );
} finally {
  await browser.close();
}
