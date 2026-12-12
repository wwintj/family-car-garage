import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, mkdir, open, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";

import {
  MAX_ATTACHMENT_BYTES,
  MAX_TEXT_ATTACHMENT_BYTES,
  type AttachmentMimeType,
} from "@/lib/knowledge-types";

import { KnowledgeError } from "./knowledge-errors";

const STORAGE_KEY_PATTERN = /^[0-9a-f]{32}$/;
const MAX_FILE_NAME_CHARS = 200;
const HEAD_BYTES = 16;

export function createStorageKey(): string {
  return randomBytes(16).toString("hex");
}

/** Absolute path of a stored file; refuses anything outside the root. */
export function storagePathFor(root: string, storageKey: string): string {
  if (!STORAGE_KEY_PATTERN.test(storageKey)) {
    throw new KnowledgeError("FILE_MISSING");
  }

  const base = path.resolve(root);
  const target = path.resolve(base, storageKey.slice(0, 2), storageKey);

  if (!target.startsWith(base + path.sep)) {
    throw new KnowledgeError("FILE_MISSING");
  }

  return target;
}

/**
 * Keeps only a display name: no directories, control characters or
 * bidi overrides; at most 200 characters with the extension preserved.
 */
export function sanitizeFileName(input: string): string {
  const base = input.normalize("NFC").split(/[/\\]/).at(-1) ?? "";
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "");

  if (!cleaned) {
    return "未命名文件";
  }

  const chars = Array.from(cleaned);

  if (chars.length <= MAX_FILE_NAME_CHARS) {
    return cleaned;
  }

  const extension = path.extname(cleaned).slice(0, 12);
  const keep = MAX_FILE_NAME_CHARS - Array.from(extension).length;
  return chars.slice(0, keep).join("") + extension;
}

function isUtf8Text(bytes: Buffer): boolean {
  let text: string;

  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return false;
  }

  // Allow tab, newline and carriage return; any other C0 control means binary.
  return !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text);
}

/**
 * Detects the real type from content. Browser-supplied MIME types and
 * extensions are never trusted; the name only chooses text vs Markdown.
 */
export function detectFileType(
  head: Buffer,
  fileName: string,
  readWhole: () => Buffer | null,
): AttachmentMimeType | null {
  if (head.subarray(0, 5).toString("latin1") === "%PDF-") {
    return "application/pdf";
  }

  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return "image/jpeg";
  }

  if (
    head
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "image/png";
  }

  if (
    head.subarray(0, 4).toString("latin1") === "RIFF" &&
    head.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return "image/webp";
  }

  const whole = readWhole();

  if (whole && isUtf8Text(whole)) {
    return /\.(md|markdown)$/i.test(fileName) ? "text/markdown" : "text/plain";
  }

  return null;
}

export type TempUpload = {
  tempPath: string;
  sizeBytes: number;
  sha256: string;
  head: Buffer;
};

/**
 * Streams an upload into the temp directory, hashing as it goes and aborting
 * as soon as the size limit is passed. The partial file is removed on error.
 */
export async function writeStreamToTemp(
  source: AsyncIterable<Uint8Array>,
  tempDir: string,
  maxBytes = MAX_ATTACHMENT_BYTES,
): Promise<TempUpload> {
  await mkdir(tempDir, { recursive: true, mode: 0o700 });
  const tempPath = path.join(tempDir, `${createStorageKey()}.part`);
  const handle = await open(
    tempPath,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
    0o600,
  );
  const hash = createHash("sha256");
  const headParts: Buffer[] = [];
  let headLength = 0;
  let sizeBytes = 0;

  try {
    for await (const chunk of source) {
      sizeBytes += chunk.byteLength;

      if (sizeBytes > maxBytes) {
        throw new KnowledgeError("TOO_LARGE");
      }

      if (headLength < HEAD_BYTES) {
        headParts.push(Buffer.from(chunk.subarray(0, HEAD_BYTES - headLength)));
        headLength += Math.min(chunk.byteLength, HEAD_BYTES - headLength);
      }

      hash.update(chunk);
      await handle.write(chunk);
    }

    await handle.sync();
  } catch (error) {
    await handle.close().catch(() => undefined);
    await removeQuietly(tempPath);
    throw error;
  }

  await handle.close();

  if (sizeBytes === 0) {
    await removeQuietly(tempPath);
    throw new KnowledgeError("EMPTY_FILE");
  }

  return {
    tempPath,
    sizeBytes,
    sha256: hash.digest("hex"),
    head: Buffer.concat(headParts),
  };
}

/** Reads a temp file for text detection, but only when it is small enough. */
export async function readSmallFile(
  filePath: string,
  sizeBytes: number,
): Promise<Buffer | null> {
  return sizeBytes <= MAX_TEXT_ATTACHMENT_BYTES ? readFile(filePath) : null;
}

/** Moves a finished upload into private storage (same disk: rename). */
export async function moveIntoStorage(
  tempPath: string,
  root: string,
  storageKey: string,
): Promise<string> {
  const target = storagePathFor(root, storageKey);
  await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });

  try {
    await rename(tempPath, target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") {
      throw error;
    }

    await copyFile(tempPath, target, constants.COPYFILE_EXCL);
    const handle = await open(target, "r");
    await handle.sync();
    await handle.close();
    await removeQuietly(tempPath);
  }

  return target;
}

export async function removeQuietly(filePath: string): Promise<void> {
  await rm(filePath, { force: true }).catch(() => undefined);
}
