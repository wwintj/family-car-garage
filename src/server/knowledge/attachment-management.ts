import "server-only";

import { AuditAction } from "@/generated/prisma/client";
import {
  MAX_ATTACHMENT_BYTES,
  type AttachmentMimeType,
} from "@/lib/knowledge-types";
import { getServerEnv } from "@/lib/env";
import { appendAuditLog } from "@/server/auth/audit";
import { getPrismaClient } from "@/server/db/prisma";

import {
  createStorageKey,
  detectFileType,
  moveIntoStorage,
  readSmallFile,
  removeQuietly,
  sanitizeFileName,
  writeStreamToTemp,
} from "./attachment-files";
import {
  canViewerAccessVehicle,
  lockKnowledgeActor,
  type KnowledgeMutationContext,
} from "./knowledge-actor";
import { KnowledgeError } from "./knowledge-errors";

export type StorageDirs = { privateDir: string; tempDir: string };

export function getStorageDirs(): StorageDirs {
  const env = getServerEnv();
  return { privateDir: env.PRIVATE_UPLOAD_DIR, tempDir: env.TEMP_UPLOAD_DIR };
}

/** Optional lower cap from ATTACHMENT_MAX_BYTES; it can never raise the limit. */
export function getAttachmentMaxBytes(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const configured = Number(env.ATTACHMENT_MAX_BYTES);

  return Number.isInteger(configured) && configured > 0
    ? Math.min(configured, MAX_ATTACHMENT_BYTES)
    : MAX_ATTACHMENT_BYTES;
}

export type UploadedAttachment = {
  id: string;
  mimeType: AttachmentMimeType;
  sizeBytes: number;
};

/**
 * Upload flow: check access, stream to temp, detect type, insert PENDING,
 * move into private storage, mark ACTIVE + audit. Files and rows that do not
 * reach ACTIVE are cleaned up here; anything left by a crash is found by the
 * reconcile command.
 */
export async function uploadAttachment(
  actor: KnowledgeMutationContext,
  vehicleId: string,
  input: { fileName: string; body: AsyncIterable<Uint8Array> },
  deps: { dirs?: StorageDirs; maxBytes?: number } = {},
): Promise<UploadedAttachment> {
  const prisma = getPrismaClient();
  const dirs = deps.dirs ?? getStorageDirs();
  const user = await prisma.user.findUnique({
    where: { id: actor.userId },
    select: { id: true, role: true },
  });

  // Cheap check first, so unauthorised users cannot fill the disk.
  if (!user || !(await canViewerAccessVehicle(prisma, user, vehicleId))) {
    throw new KnowledgeError("VEHICLE_NOT_FOUND");
  }

  const originalName = sanitizeFileName(input.fileName);
  const upload = await writeStreamToTemp(
    input.body,
    dirs.tempDir,
    deps.maxBytes ?? getAttachmentMaxBytes(),
  );
  let storedPath: string | null = null;
  let attachmentId: string | null = null;

  try {
    const whole = await readSmallFile(upload.tempPath, upload.sizeBytes);
    const mimeType = detectFileType(upload.head, originalName, () => whole);

    if (!mimeType) {
      throw new KnowledgeError("UNSUPPORTED_TYPE");
    }

    const storageKey = createStorageKey();
    const pending = await prisma.$transaction(async (transaction) => {
      await lockKnowledgeActor(transaction, actor, vehicleId, {
        adminOnly: false,
        requireActiveVehicle: true,
      });

      return transaction.attachment.create({
        data: {
          vehicleId,
          uploadedByUserId: actor.userId,
          storageKey,
          originalName,
          mimeType,
          sizeBytes: upload.sizeBytes,
          sha256: upload.sha256,
        },
        select: { id: true },
      });
    });
    attachmentId = pending.id;

    storedPath = await moveIntoStorage(
      upload.tempPath,
      dirs.privateDir,
      storageKey,
    );

    await prisma.$transaction(async (transaction) => {
      await transaction.attachment.update({
        where: { id: pending.id },
        data: { status: "ACTIVE", activatedAt: new Date() },
      });
      await appendAuditLog(
        {
          actorUserId: actor.userId,
          action: AuditAction.ATTACHMENT_UPLOADED,
          targetType: "Attachment",
          targetId: pending.id,
          metadata: {
            vehicleId,
            mimeType,
            sizeBytes: upload.sizeBytes,
            sha256: upload.sha256,
          },
          ipAddress: actor.ipAddress,
        },
        transaction,
      );
    });

    return { id: pending.id, mimeType, sizeBytes: upload.sizeBytes };
  } catch (error) {
    await removeQuietly(upload.tempPath);

    if (storedPath) {
      await removeQuietly(storedPath);
    }

    if (attachmentId) {
      await prisma.attachment
        .update({ where: { id: attachmentId }, data: { status: "FAILED" } })
        .catch(() => undefined);
    }

    throw error;
  }
}

/** Uploads pasted text as a UTF-8 .txt attachment through the same pipeline. */
export async function uploadTextAsAttachment(
  actor: KnowledgeMutationContext,
  vehicleId: string,
  input: { title: string; text: string },
  deps: { dirs?: StorageDirs } = {},
): Promise<UploadedAttachment> {
  const bytes = Buffer.from(input.text, "utf8");

  async function* body() {
    yield new Uint8Array(bytes);
  }

  return uploadAttachment(
    actor,
    vehicleId,
    { fileName: `${input.title}.txt`, body: body() },
    deps,
  );
}

export async function archiveAttachment(
  actor: KnowledgeMutationContext,
  attachmentId: string,
): Promise<void> {
  const prisma = getPrismaClient();
  const existing = await prisma.attachment.findUnique({
    where: { id: attachmentId },
    select: { vehicleId: true },
  });

  if (!existing) {
    throw new KnowledgeError("NOT_FOUND");
  }

  await prisma.$transaction(async (transaction) => {
    await lockKnowledgeActor(transaction, actor, existing.vehicleId, {
      adminOnly: true,
      requireActiveVehicle: false,
    });

    const attachment = await transaction.attachment.findUnique({
      where: { id: attachmentId },
      select: {
        status: true,
        documentVersions: {
          where: { document: { isArchived: false } },
          select: { id: true },
          take: 1,
        },
      },
    });

    if (!attachment) {
      throw new KnowledgeError("NOT_FOUND");
    }

    if (attachment.status !== "ACTIVE") {
      throw new KnowledgeError("ALREADY_ARCHIVED");
    }

    if (attachment.documentVersions.length > 0) {
      throw new KnowledgeError("IN_USE");
    }

    await transaction.attachment.update({
      where: { id: attachmentId },
      data: {
        status: "ARCHIVED",
        archivedAt: new Date(),
        archivedByUserId: actor.userId,
      },
    });
    await appendAuditLog(
      {
        actorUserId: actor.userId,
        action: AuditAction.ATTACHMENT_ARCHIVED,
        targetType: "Attachment",
        targetId: attachmentId,
        metadata: { vehicleId: existing.vehicleId },
        ipAddress: actor.ipAddress,
      },
      transaction,
    );
  });
}

export async function recordAttachmentDownload(
  actor: KnowledgeMutationContext,
  attachment: { id: string; vehicleId: string },
  inline: boolean,
): Promise<void> {
  await appendAuditLog({
    actorUserId: actor.userId,
    action: AuditAction.ATTACHMENT_DOWNLOADED,
    targetType: "Attachment",
    targetId: attachment.id,
    metadata: { vehicleId: attachment.vehicleId, inline },
    ipAddress: actor.ipAddress,
  });
}
