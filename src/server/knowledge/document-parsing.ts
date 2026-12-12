import "server-only";

import { readFile, stat } from "node:fs/promises";

import { ATTACHMENT_TYPES, isAttachmentMimeType } from "@/lib/knowledge-types";
import { getPrismaClient } from "@/server/db/prisma";

import { storagePathFor } from "./attachment-files";
import { getStorageDirs, type StorageDirs } from "./attachment-management";
import {
  chunkPages,
  chunkPlainText,
  normalizeExtractedText,
  type ChunkDraft,
} from "./document-chunking";
import { KnowledgeError } from "./knowledge-errors";
import { extractPdfText, PdfExtractionError } from "./pdf-extract";

export type ParseOutcome =
  | { status: "PARSED"; pageCount: number | null; chunkCount: number }
  | { status: "FAILED"; error: string }
  | { status: "UNSUPPORTED" };

export type ParseDeps = {
  dirs?: StorageDirs;
  extractPdf?: typeof extractPdfText;
};

// One parse at a time: PDF parsing is memory-heavy and must not starve the
// core app. Later requests wait their turn.
let queue: Promise<unknown> = Promise.resolve();

function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task, task);
  queue = result.catch(() => undefined);
  return result;
}

async function extractChunks(
  mimeType: string,
  filePath: string,
  deps: ParseDeps,
): Promise<{ chunks: ChunkDraft[]; pageCount: number | null } | null> {
  const kind = isAttachmentMimeType(mimeType)
    ? ATTACHMENT_TYPES[mimeType].parse
    : null;

  if (kind === "text") {
    let text: string;

    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(
        await readFile(filePath),
      );
    } catch {
      throw new ParseFailure("INVALID_TEXT");
    }

    return {
      chunks: chunkPlainText(text, mimeType === "text/markdown"),
      pageCount: null,
    };
  }

  if (kind === "pdf") {
    const pages = await (deps.extractPdf ?? extractPdfText)(filePath);
    return {
      chunks: chunkPages(
        pages.map((page) => ({
          pageNumber: page.pageNumber,
          text: normalizeExtractedText(page.text),
        })),
        { markdown: false },
      ),
      pageCount: pages.length,
    };
  }

  return null;
}

class ParseFailure extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/**
 * Parses a document version once. Chunks are inserted in the same transaction
 * that marks the version PARSED; the database refuses any later change.
 */
export function parseDocumentVersion(
  versionId: string,
  deps: ParseDeps = {},
): Promise<ParseOutcome> {
  return runExclusive(async () => {
    const prisma = getPrismaClient();
    const version = await prisma.documentVersion.findUnique({
      where: { id: versionId },
      select: {
        parseStatus: true,
        attachment: {
          select: { storageKey: true, mimeType: true, status: true },
        },
      },
    });

    if (!version) {
      throw new KnowledgeError("NOT_FOUND");
    }

    if (version.parseStatus === "PARSED") {
      throw new KnowledgeError("ALREADY_PARSED");
    }

    const dirs = deps.dirs ?? getStorageDirs();
    let outcome: ParseOutcome;
    let chunks: ChunkDraft[] = [];

    try {
      const filePath = storagePathFor(
        dirs.privateDir,
        version.attachment.storageKey,
      );
      await stat(filePath).catch(() => {
        throw new ParseFailure("FILE_MISSING");
      });
      const extracted = await extractChunks(
        version.attachment.mimeType,
        filePath,
        deps,
      );

      if (!extracted) {
        outcome = { status: "UNSUPPORTED" };
      } else if (extracted.chunks.length === 0) {
        outcome = { status: "FAILED", error: "NO_TEXT" };
      } else {
        chunks = extracted.chunks;
        outcome = {
          status: "PARSED",
          pageCount: extracted.pageCount,
          chunkCount: chunks.length,
        };
      }
    } catch (error) {
      if (
        error instanceof ParseFailure ||
        error instanceof PdfExtractionError
      ) {
        outcome = { status: "FAILED", error: error.code };
      } else if (
        error instanceof KnowledgeError &&
        error.code === "FILE_MISSING"
      ) {
        outcome = { status: "FAILED", error: "FILE_MISSING" };
      } else {
        throw error;
      }
    }

    await prisma.$transaction(async (transaction) => {
      if (outcome.status === "PARSED") {
        await transaction.documentChunk.createMany({
          data: chunks.map((chunk) => ({ ...chunk, versionId })),
        });
      }

      await transaction.documentVersion.update({
        where: { id: versionId },
        data: {
          parseStatus: outcome.status,
          parseError: outcome.status === "FAILED" ? outcome.error : null,
          pageCount: outcome.status === "PARSED" ? outcome.pageCount : null,
          chunkCount: outcome.status === "PARSED" ? outcome.chunkCount : 0,
          parsedAt: new Date(),
        },
      });
    });

    return outcome;
  });
}
