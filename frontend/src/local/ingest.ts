import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { contentTypeOf } from "../api/types";
import { MAX_UPLOAD_BYTES } from "../contracts";
import type { Source } from "./types";
export interface IngestOptions {
  allowShort?: boolean;
  signal: AbortSignal;
  ocr: boolean;
  progress: (message: string) => void;
}
export async function readSource(
  file: File,
  opts: IngestOptions,
): Promise<Omit<Source, "id" | "createdAt">> {
  const type = contentTypeOf(file);
  if (
    ![
      "text/plain",
      "text/markdown",
      "application/pdf",
      "image/png",
      "image/jpeg",
    ].includes(type) ||
    file.size > MAX_UPLOAD_BYTES ||
    !file.size
  )
    throw new Error(
      "Choose a nonempty PDF, PNG, JPG, TXT or MD file up to 10 MB.",
    );
  opts.signal.throwIfAborted();
  const data = new Uint8Array(await file.arrayBuffer());
  if (
    type === "application/pdf" &&
    new TextDecoder().decode(data.slice(0, 5)) !== "%PDF-"
  )
    throw new Error("This file does not contain a valid PDF header.");
  if (type.startsWith("image/")) {
    const png =
      data[0] === 137 && data[1] === 80 && data[2] === 78 && data[3] === 71;
    const jpeg = data[0] === 255 && data[1] === 216 && data[2] === 255;
    if ((type === "image/png" && !png) || (type === "image/jpeg" && !jpeg))
      throw new Error("The image contents do not match its file type.");
  }
  let ocrWorker: Awaited<
    ReturnType<(typeof import("tesseract.js"))["createWorker"]>
  > | null = null;
  const ocr = async (input: File | HTMLCanvasElement) => {
    if (!opts.ocr)
      throw new Error(
        "This source needs OCR. Enable the optional English OCR download, or paste a transcript instead.",
      );
    opts.signal.throwIfAborted();
    if (!ocrWorker) {
      const { createWorker } = await import("tesseract.js");
      ocrWorker = await createWorker("eng", 1, {
        logger: (m) =>
          opts.progress(
            `OCR: ${m.status}${m.progress ? ` ${Math.round(m.progress * 100)}%` : ""}`,
          ),
      });
    }
    const abort = () => {
      void ocrWorker?.terminate();
    };
    opts.signal.addEventListener("abort", abort, { once: true });
    try {
      return (await ocrWorker.recognize(input)).data.text;
    } finally {
      opts.signal.removeEventListener("abort", abort);
    }
  };
  try {
    const pages: { page: number; text: string }[] = [];
    if (type === "application/pdf") {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      const task = pdfjs.getDocument({ data });
      const abort = () => {
        void task.destroy();
      };
      opts.signal.addEventListener("abort", abort, { once: true });
      try {
        const pdf = await task.promise;
        if (pdf.numPages > 50)
          throw new Error(
            "Split this PDF into documents of 50 pages or fewer.",
          );
        for (let i = 1; i <= pdf.numPages; i++) {
          opts.signal.throwIfAborted();
          opts.progress(`Reading ${file.name} · page ${i} of ${pdf.numPages}`);
          const page = await pdf.getPage(i),
            content = await page.getTextContent();
          let text = content.items
            .map((item) =>
              "str" in item
                ? item.str + ("hasEOL" in item && item.hasEOL ? "\n" : " ")
                : "",
            )
            .join("");
          if (text.trim().length < 30) {
            const viewport = page.getViewport({ scale: 1.5 }),
              canvas = document.createElement("canvas");
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            await page.render({ canvas, viewport }).promise;
            text = await ocr(canvas);
          }
          pages.push({ page: i, text });
        }
      } finally {
        opts.signal.removeEventListener("abort", abort);
        await task.destroy();
      }
    } else if (type.startsWith("image/")) {
      pages.push({ page: 1, text: await ocr(file) });
    } else {
      opts.progress(`Reading ${file.name}`);
      pages.push({
        page: 1,
        text: new TextDecoder("utf-8", { fatal: true }).decode(data),
      });
    }
    opts.signal.throwIfAborted();
    const text = pages.map((p) => p.text).join("\n\n");
    if (text.length > 150_000)
      throw new Error(
        "This source exceeds 150,000 extracted characters. Split it into smaller sources.",
      );
    if (!opts.allowShort && text.trim().length < 12)
      throw new Error(
        "Not enough readable text. Try clearer notes or paste the content.",
      );
    return { name: file.name, text, type, pages };
  } finally {
    if (ocrWorker)
      await (ocrWorker as { terminate: () => Promise<unknown> }).terminate();
  }
}
