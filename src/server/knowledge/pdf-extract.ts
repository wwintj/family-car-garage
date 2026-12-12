import "server-only";

import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";

import type { ExtractedPage } from "./document-chunking";

export const PDF_LIMITS = {
  maxPages: 1000,
  maxChars: 5_000_000,
  timeoutMs: 60_000,
  maxOldGenerationSizeMb: 512,
} as const;

export type PdfFailureCode =
  | "PDF_INVALID"
  | "PDF_TOO_MANY_PAGES"
  | "PDF_TOO_MUCH_TEXT"
  | "PDF_TIMEOUT"
  | "PDF_WORKER_FAILED";

export class PdfExtractionError extends Error {
  constructor(readonly code: PdfFailureCode) {
    super(code);
    this.name = "PdfExtractionError";
  }
}

/**
 * Runs inside the worker. pdfjs is given the bytes directly (no URL), font
 * faces and eval are disabled, and only bundled CMaps/standard fonts are read
 * from disk, so the parser never touches the network.
 */
const WORKER_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
const { readFile } = require("node:fs/promises");

// Text extraction does not render; stub the canvas types so pdfjs does not
// try to load a native canvas backend.
globalThis.DOMMatrix ??= class DOMMatrix {};
globalThis.Path2D ??= class Path2D {};
globalThis.ImageData ??= class ImageData {};

(async () => {
  const pdfjs = await import(workerData.moduleUrl);
  const data = new Uint8Array(await readFile(workerData.filePath));
  const loadingTask = pdfjs.getDocument({
    data,
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    enableXfa: false,
    verbosity: 0,
    cMapUrl: workerData.cMapDir,
    cMapPacked: true,
    standardFontDataUrl: workerData.fontDir,
  });
  const document = await loadingTask.promise;

  if (document.numPages > workerData.maxPages) {
    parentPort.postMessage({ ok: false, code: "PDF_TOO_MANY_PAGES" });
    return;
  }

  const pages = [];
  let total = 0;

  for (let number = 1; number <= document.numPages; number += 1) {
    const page = await document.getPage(number);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\\n" : "") : ""))
      .join("");
    total += text.length;

    if (total > workerData.maxChars) {
      parentPort.postMessage({ ok: false, code: "PDF_TOO_MUCH_TEXT" });
      return;
    }

    pages.push({ pageNumber: number, text });
    page.cleanup();
  }

  await loadingTask.destroy();
  parentPort.postMessage({ ok: true, pages });
})().catch(() => {
  parentPort.postMessage({ ok: false, code: "PDF_INVALID" });
});
`;

function resolvePdfjs() {
  const require = createRequire(path.join(process.cwd(), "package.json"));
  // Built at runtime so bundlers leave pdfjs out of the server bundle.
  const entry = require.resolve(
    ["pdfjs-dist", "legacy", "build", "pdf.mjs"].join("/"),
  );
  const root = path.resolve(path.dirname(entry), "..", "..");

  return {
    moduleUrl: pathToFileURL(entry).href,
    cMapDir: path.join(root, "cmaps") + path.sep,
    fontDir: path.join(root, "standard_fonts") + path.sep,
  };
}

export async function extractPdfText(
  filePath: string,
  limits: Partial<Record<keyof typeof PDF_LIMITS, number>> = {},
): Promise<ExtractedPage[]> {
  const settings = { ...PDF_LIMITS, ...limits };
  let resolved;

  try {
    resolved = resolvePdfjs();
  } catch {
    throw new PdfExtractionError("PDF_WORKER_FAILED");
  }

  const worker = new Worker(WORKER_SOURCE, {
    eval: true,
    workerData: {
      ...resolved,
      filePath,
      maxPages: settings.maxPages,
      maxChars: settings.maxChars,
    },
    resourceLimits: {
      maxOldGenerationSizeMb: settings.maxOldGenerationSizeMb,
      maxYoungGenerationSizeMb: 64,
    },
    stdout: true,
    stderr: true,
  });

  return new Promise<ExtractedPage[]>((resolve, reject) => {
    let settled = false;
    const finish = (action: () => void) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        void worker.terminate();
        action();
      }
    };
    const timer = setTimeout(
      () => finish(() => reject(new PdfExtractionError("PDF_TIMEOUT"))),
      settings.timeoutMs,
    );

    // Drain the worker's output; pdfjs warnings must not reach server logs.
    worker.stdout.resume();
    worker.stderr.resume();

    worker.on(
      "message",
      (message: {
        ok: boolean;
        code?: PdfFailureCode;
        pages?: ExtractedPage[];
      }) => {
        finish(() =>
          message.ok && message.pages
            ? resolve(message.pages)
            : reject(new PdfExtractionError(message.code ?? "PDF_INVALID")),
        );
      },
    );
    worker.on("error", () =>
      finish(() => reject(new PdfExtractionError("PDF_WORKER_FAILED"))),
    );
    worker.on("exit", () =>
      finish(() => reject(new PdfExtractionError("PDF_WORKER_FAILED"))),
    );
  });
}
