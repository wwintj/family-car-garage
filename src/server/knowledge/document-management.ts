import "server-only";

import { AuditAction, Prisma } from "@/generated/prisma/client";
import { appendAuditLog } from "@/server/auth/audit";
import { getPrismaClient } from "@/server/db/prisma";

import {
  uploadTextAsAttachment,
  type StorageDirs,
} from "./attachment-management";
import {
  parseDocumentVersion,
  type ParseDeps,
  type ParseOutcome,
} from "./document-parsing";
import {
  lockKnowledgeActor,
  type KnowledgeMutationContext,
} from "./knowledge-actor";
import { KnowledgeError } from "./knowledge-errors";
import type {
  DocumentMetaInput,
  DocumentVersionInput,
} from "./knowledge-validation";

type TransactionClient = Prisma.TransactionClient;

export type DocumentDeps = ParseDeps & { dirs?: StorageDirs };

function toDate(value: string | null): Date | null {
  return value ? new Date(`${value}T00:00:00Z`) : null;
}

/** Pasted text becomes a .txt attachment first, so every version has a file. */
async function resolveVersionAttachment(
  actor: KnowledgeMutationContext,
  vehicleId: string,
  title: string,
  version: DocumentVersionInput,
  deps: DocumentDeps,
): Promise<string> {
  if (version.attachmentId) {
    return version.attachmentId;
  }

  const uploaded = await uploadTextAsAttachment(
    actor,
    vehicleId,
    { title, text: version.text ?? "" },
    { dirs: deps.dirs },
  );
  return uploaded.id;
}

async function requireUsableAttachment(
  transaction: TransactionClient,
  attachmentId: string,
  vehicleId: string,
) {
  const attachment = await transaction.attachment.findUnique({
    where: { id: attachmentId },
    select: { vehicleId: true, status: true },
  });

  if (
    !attachment ||
    attachment.vehicleId !== vehicleId ||
    attachment.status !== "ACTIVE"
  ) {
    throw new KnowledgeError("ATTACHMENT_NOT_USABLE");
  }
}

async function insertVersion(
  transaction: TransactionClient,
  actor: KnowledgeMutationContext,
  documentId: string,
  versionNumber: number,
  attachmentId: string,
  version: DocumentVersionInput,
) {
  const created = await transaction.documentVersion.create({
    data: {
      documentId,
      versionNumber,
      versionLabel: version.versionLabel,
      publishedOn: toDate(version.publishedOn),
      retrievedOn: toDate(version.retrievedOn),
      confirmedOn: toDate(version.confirmedOn),
      attachmentId,
      createdByUserId: actor.userId,
    },
    select: { id: true },
  });

  await appendAuditLog(
    {
      actorUserId: actor.userId,
      action: AuditAction.DOCUMENT_VERSION_ADDED,
      targetType: "DocumentVersion",
      targetId: created.id,
      metadata: { documentId, versionNumber, attachmentId },
      ipAddress: actor.ipAddress,
    },
    transaction,
  );

  return created.id;
}

async function parseQuietly(
  versionId: string,
  deps: DocumentDeps,
): Promise<ParseOutcome | null> {
  try {
    return await parseDocumentVersion(versionId, deps);
  } catch {
    // The version stays PENDING and can be re-parsed from the document page.
    return null;
  }
}

export async function createDocument(
  actor: KnowledgeMutationContext,
  vehicleId: string,
  input: { meta: DocumentMetaInput; version: DocumentVersionInput },
  deps: DocumentDeps = {},
) {
  const prisma = getPrismaClient();
  // Authorise before writing anything to disk.
  await prisma.$transaction((transaction) =>
    lockKnowledgeActor(transaction, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: true,
    }),
  );
  const attachmentId = await resolveVersionAttachment(
    actor,
    vehicleId,
    input.meta.title,
    input.version,
    deps,
  );

  const created = await prisma.$transaction(async (transaction) => {
    await lockKnowledgeActor(transaction, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: true,
    });
    await requireUsableAttachment(transaction, attachmentId, vehicleId);

    const document = await transaction.document.create({
      data: { vehicleId, ...input.meta, createdByUserId: actor.userId },
      select: { id: true },
    });
    await appendAuditLog(
      {
        actorUserId: actor.userId,
        action: AuditAction.DOCUMENT_CHANGED,
        targetType: "Document",
        targetId: document.id,
        metadata: {
          vehicleId,
          change: "created",
          category: input.meta.category,
          trustLevel: input.meta.trustLevel,
        },
        ipAddress: actor.ipAddress,
      },
      transaction,
    );
    const versionId = await insertVersion(
      transaction,
      actor,
      document.id,
      1,
      attachmentId,
      input.version,
    );

    return { documentId: document.id, versionId };
  });

  return { ...created, parse: await parseQuietly(created.versionId, deps) };
}

async function loadDocumentVehicle(documentId: string) {
  const document = await getPrismaClient().document.findUnique({
    where: { id: documentId },
    select: { vehicleId: true, title: true },
  });

  if (!document) {
    throw new KnowledgeError("NOT_FOUND");
  }

  return document;
}

export async function addDocumentVersion(
  actor: KnowledgeMutationContext,
  documentId: string,
  version: DocumentVersionInput,
  deps: DocumentDeps = {},
) {
  const prisma = getPrismaClient();
  const { vehicleId, title } = await loadDocumentVehicle(documentId);
  await prisma.$transaction((transaction) =>
    lockKnowledgeActor(transaction, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: true,
    }),
  );
  const attachmentId = await resolveVersionAttachment(
    actor,
    vehicleId,
    title,
    version,
    deps,
  );

  const versionId = await prisma.$transaction(async (transaction) => {
    await lockKnowledgeActor(transaction, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: true,
    });
    await requireUsableAttachment(transaction, attachmentId, vehicleId);

    const document = await transaction.document.findUnique({
      where: { id: documentId },
      select: {
        isArchived: true,
        versions: {
          select: { versionNumber: true },
          orderBy: { versionNumber: "desc" },
          take: 1,
        },
      },
    });

    if (!document) {
      throw new KnowledgeError("NOT_FOUND");
    }

    if (document.isArchived) {
      throw new KnowledgeError("ALREADY_ARCHIVED");
    }

    return insertVersion(
      transaction,
      actor,
      documentId,
      (document.versions[0]?.versionNumber ?? 0) + 1,
      attachmentId,
      version,
    );
  });

  return { versionId, parse: await parseQuietly(versionId, deps) };
}

const META_FIELDS = [
  "title",
  "category",
  "trustLevel",
  "region",
  "applicability",
  "officialUrl",
  "notes",
] as const;

export async function updateDocument(
  actor: KnowledgeMutationContext,
  documentId: string,
  input:
    | { action: "update"; meta: DocumentMetaInput }
    | { action: "archive" }
    | { action: "restore" },
) {
  const { vehicleId } = await loadDocumentVehicle(documentId);

  await getPrismaClient().$transaction(async (transaction) => {
    await lockKnowledgeActor(transaction, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: false,
    });
    const current = await transaction.document.findUnique({
      where: { id: documentId },
      select: {
        title: true,
        category: true,
        trustLevel: true,
        region: true,
        applicability: true,
        officialUrl: true,
        notes: true,
        isArchived: true,
      },
    });

    if (!current) {
      throw new KnowledgeError("NOT_FOUND");
    }

    let metadata: Record<string, unknown>;

    if (input.action === "update") {
      const changedFields = META_FIELDS.filter(
        (field) => input.meta[field] !== current[field],
      );

      if (changedFields.length === 0) {
        throw new KnowledgeError("NO_CHANGES");
      }

      await transaction.document.update({
        where: { id: documentId },
        data: input.meta,
      });
      metadata = { vehicleId, change: "updated", changedFields };
    } else {
      const isArchived = input.action === "archive";

      if (current.isArchived === isArchived) {
        throw new KnowledgeError("NO_CHANGES");
      }

      await transaction.document.update({
        where: { id: documentId },
        data: { isArchived },
      });
      metadata = { vehicleId, change: isArchived ? "archived" : "restored" };
    }

    await appendAuditLog(
      {
        actorUserId: actor.userId,
        action: AuditAction.DOCUMENT_CHANGED,
        targetType: "Document",
        targetId: documentId,
        metadata,
        ipAddress: actor.ipAddress,
      },
      transaction,
    );
  });
}

/** Retries parsing of a version that is still pending or failed. */
export async function retryDocumentParse(
  actor: KnowledgeMutationContext,
  versionId: string,
  deps: DocumentDeps = {},
): Promise<ParseOutcome> {
  const prisma = getPrismaClient();
  const version = await prisma.documentVersion.findUnique({
    where: { id: versionId },
    select: { parseStatus: true, document: { select: { vehicleId: true } } },
  });

  if (!version) {
    throw new KnowledgeError("NOT_FOUND");
  }

  await prisma.$transaction((transaction) =>
    lockKnowledgeActor(transaction, actor, version.document.vehicleId, {
      adminOnly: true,
      requireActiveVehicle: false,
    }),
  );

  if (version.parseStatus === "PARSED") {
    throw new KnowledgeError("ALREADY_PARSED");
  }

  return parseDocumentVersion(versionId, deps);
}
