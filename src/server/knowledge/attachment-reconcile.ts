import "server-only";

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import { getPrismaClient } from "@/server/db/prisma";

import { removeQuietly, storagePathFor } from "./attachment-files";
import type { StorageDirs } from "./attachment-management";

/** Uploads still PENDING after this long are considered abandoned. */
export const STALE_PENDING_MS = 60 * 60 * 1000;

export type ReconcileReport = {
  stalePending: string[];
  leftoverTempFiles: string[];
  orphanStoredFiles: string[];
  missingFiles: string[];
  hashMismatches: string[];
  applied: boolean;
};

async function sha256Of(filePath: string): Promise<string> {
  const hash = createHash("sha256");

  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk as Buffer);
  }

  return hash.digest("hex");
}

async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(
    () => [],
  );
  const files: string[] = [];

  for (const entry of entries) {
    const full = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      files.push(...(await listFiles(full)));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }

  return files;
}

/**
 * Detects what the non-atomic upload flow can leave behind after a crash.
 * Report-only by default. With `apply`, stale PENDING rows become FAILED and
 * old temp files are removed. Files in private storage are never deleted
 * here: orphans are only reported, for a person to look at.
 */
export async function reconcileAttachments(options: {
  dirs: StorageDirs;
  apply: boolean;
  verifyHashes?: boolean;
  now?: Date;
}): Promise<ReconcileReport> {
  const prisma = getPrismaClient();
  const now = options.now ?? new Date();
  const staleBefore = new Date(now.getTime() - STALE_PENDING_MS);
  const report: ReconcileReport = {
    stalePending: [],
    leftoverTempFiles: [],
    orphanStoredFiles: [],
    missingFiles: [],
    hashMismatches: [],
    applied: options.apply,
  };

  const stale = await prisma.attachment.findMany({
    where: { status: "PENDING", createdAt: { lt: staleBefore } },
    select: { id: true },
  });
  report.stalePending = stale.map((row) => row.id);

  for (const file of await listFiles(options.dirs.tempDir)) {
    const info = await stat(file).catch(() => null);

    if (info && info.mtime < staleBefore && file.endsWith(".part")) {
      report.leftoverTempFiles.push(path.basename(file));
    }
  }

  const stored = await prisma.attachment.findMany({
    where: { status: { in: ["ACTIVE", "ARCHIVED", "PENDING"] } },
    select: { id: true, storageKey: true, sha256: true, status: true },
  });
  const known = new Set<string>();

  for (const row of stored) {
    const filePath = storagePathFor(options.dirs.privateDir, row.storageKey);
    known.add(path.resolve(filePath));

    if (row.status === "PENDING") {
      continue;
    }

    const info = await stat(filePath).catch(() => null);

    if (!info?.isFile()) {
      report.missingFiles.push(row.id);
    } else if (
      options.verifyHashes &&
      (await sha256Of(filePath)) !== row.sha256
    ) {
      report.hashMismatches.push(row.id);
    }
  }

  for (const file of await listFiles(options.dirs.privateDir)) {
    if (!known.has(path.resolve(file))) {
      report.orphanStoredFiles.push(
        path.relative(options.dirs.privateDir, file),
      );
    }
  }

  if (options.apply) {
    if (report.stalePending.length > 0) {
      await prisma.attachment.updateMany({
        where: { id: { in: report.stalePending }, status: "PENDING" },
        data: { status: "FAILED" },
      });
    }

    for (const name of report.leftoverTempFiles) {
      await removeQuietly(path.join(options.dirs.tempDir, name));
    }
  }

  return report;
}
