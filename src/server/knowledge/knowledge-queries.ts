import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import {
  ATTACHMENT_TYPES,
  isAttachmentMimeType,
  type AttachmentDto,
  type DocumentPageDto,
  type DocumentSummaryDto,
  type DocumentVersionDto,
  type RuleDraftDto,
  type VehicleKnowledgePageDto,
} from "@/lib/knowledge-types";
import { getPrismaClient } from "@/server/db/prisma";

import { getDocumentDiscoveryStatus } from "./document-discovery";
import {
  isKnowledgeAdmin,
  knowledgeVehicleWhere,
  type KnowledgeViewer,
} from "./knowledge-actor";

const versionSelect = {
  id: true,
  versionNumber: true,
  versionLabel: true,
  publishedOn: true,
  retrievedOn: true,
  confirmedOn: true,
  attachmentId: true,
  parseStatus: true,
  parseError: true,
  pageCount: true,
  chunkCount: true,
  createdAt: true,
  createdBy: { select: { displayName: true } },
  attachment: { select: { originalName: true, mimeType: true } },
} satisfies Prisma.DocumentVersionSelect;

const documentSelect = {
  id: true,
  title: true,
  category: true,
  trustLevel: true,
  region: true,
  applicability: true,
  officialUrl: true,
  notes: true,
  isArchived: true,
  updatedAt: true,
  _count: { select: { versions: true } },
  versions: {
    select: versionSelect,
    orderBy: { versionNumber: "desc" },
    take: 1,
  },
} satisfies Prisma.DocumentSelect;

const ruleDraftSelect = {
  id: true,
  itemName: true,
  action: true,
  firstIntervalKm: true,
  firstIntervalMonths: true,
  intervalKm: true,
  intervalMonths: true,
  condition: true,
  notes: true,
  origin: true,
  status: true,
  createdAt: true,
  reviewedAt: true,
  reviewNote: true,
  createdBy: { select: { displayName: true } },
  reviewedBy: { select: { displayName: true } },
  sourceReferences: {
    select: {
      id: true,
      pageNumber: true,
      excerpt: true,
      documentVersion: {
        select: {
          versionNumber: true,
          document: { select: { id: true, title: true, trustLevel: true } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.RuleDraftSelect;

const dateOnly = (value: Date | null) =>
  value?.toISOString().slice(0, 10) ?? null;

function toVersionDto(
  version: Prisma.DocumentVersionGetPayload<{ select: typeof versionSelect }>,
): DocumentVersionDto {
  return {
    id: version.id,
    versionNumber: version.versionNumber,
    versionLabel: version.versionLabel,
    publishedOn: dateOnly(version.publishedOn),
    retrievedOn: dateOnly(version.retrievedOn),
    confirmedOn: dateOnly(version.confirmedOn),
    attachmentId: version.attachmentId,
    attachmentName: version.attachment.originalName,
    attachmentMimeType: version.attachment.mimeType,
    parseStatus: version.parseStatus,
    parseError: version.parseError,
    pageCount: version.pageCount,
    chunkCount: version.chunkCount,
    createdAt: version.createdAt.toISOString(),
    createdByName: version.createdBy.displayName,
  };
}

function toDocumentDto(
  document: Prisma.DocumentGetPayload<{ select: typeof documentSelect }>,
): DocumentSummaryDto {
  return {
    id: document.id,
    title: document.title,
    category: document.category,
    trustLevel: document.trustLevel,
    region: document.region,
    applicability: document.applicability,
    officialUrl: document.officialUrl,
    notes: document.notes,
    isArchived: document.isArchived,
    latestVersion: document.versions[0]
      ? toVersionDto(document.versions[0])
      : null,
    versionCount: document._count.versions,
    updatedAt: document.updatedAt.toISOString(),
  };
}

function toRuleDraftDto(
  draft: Prisma.RuleDraftGetPayload<{ select: typeof ruleDraftSelect }>,
): RuleDraftDto {
  return {
    id: draft.id,
    itemName: draft.itemName,
    action: draft.action,
    firstIntervalKm: draft.firstIntervalKm,
    firstIntervalMonths: draft.firstIntervalMonths,
    intervalKm: draft.intervalKm,
    intervalMonths: draft.intervalMonths,
    condition: draft.condition,
    notes: draft.notes,
    origin: draft.origin,
    status: draft.status,
    createdAt: draft.createdAt.toISOString(),
    createdByName: draft.createdBy.displayName,
    reviewedAt: draft.reviewedAt?.toISOString() ?? null,
    reviewedByName: draft.reviewedBy?.displayName ?? null,
    reviewNote: draft.reviewNote,
    sources: draft.sourceReferences.map((reference) => ({
      id: reference.id,
      documentId: reference.documentVersion.document.id,
      documentTitle: reference.documentVersion.document.title,
      versionNumber: reference.documentVersion.versionNumber,
      trustLevel: reference.documentVersion.document.trustLevel,
      pageNumber: reference.pageNumber,
      excerpt: reference.excerpt,
    })),
  };
}

async function findVisibleVehicle(viewer: KnowledgeViewer, vehicleId: string) {
  return getPrismaClient().vehicle.findFirst({
    where: { id: vehicleId, ...knowledgeVehicleWhere(viewer) },
    select: { id: true, name: true, status: true },
  });
}

export async function getVehicleKnowledgePage(
  viewer: KnowledgeViewer,
  vehicleId: string,
): Promise<VehicleKnowledgePageDto | null> {
  const vehicle = await findVisibleVehicle(viewer, vehicleId);

  if (!vehicle) {
    return null;
  }

  const admin = isKnowledgeAdmin(viewer);
  const prisma = getPrismaClient();
  const [attachments, documents, ruleDrafts] = await Promise.all([
    prisma.attachment.findMany({
      where: {
        vehicleId,
        status: admin ? { in: ["ACTIVE", "ARCHIVED"] } : "ACTIVE",
      },
      select: {
        id: true,
        originalName: true,
        mimeType: true,
        sizeBytes: true,
        sha256: true,
        status: true,
        createdAt: true,
        uploadedBy: { select: { displayName: true } },
        _count: { select: { documentVersions: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    prisma.document.findMany({
      where: { vehicleId, ...(admin ? {} : { isArchived: false }) },
      select: documentSelect,
      orderBy: [{ isArchived: "asc" }, { updatedAt: "desc" }],
    }),
    prisma.ruleDraft.findMany({
      where: { vehicleId, ...(admin ? {} : { status: "CONFIRMED" }) },
      select: ruleDraftSelect,
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 200,
    }),
  ]);

  return {
    vehicle,
    canManage: admin,
    canUpload: vehicle.status === "ACTIVE" && viewer.status === "ACTIVE",
    attachments: attachments.map((attachment): AttachmentDto => ({
      id: attachment.id,
      originalName: attachment.originalName,
      mimeType: attachment.mimeType,
      typeLabel: isAttachmentMimeType(attachment.mimeType)
        ? ATTACHMENT_TYPES[attachment.mimeType].label
        : attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
      sha256: attachment.sha256,
      status: attachment.status,
      createdAt: attachment.createdAt.toISOString(),
      uploadedByName: attachment.uploadedBy.displayName,
      inline: isAttachmentMimeType(attachment.mimeType)
        ? ATTACHMENT_TYPES[attachment.mimeType].inline
        : false,
      usedByDocument: attachment._count.documentVersions > 0,
    })),
    documents: documents.map(toDocumentDto),
    ruleDrafts: ruleDrafts.map(toRuleDraftDto),
    discovery: getDocumentDiscoveryStatus(),
  };
}

export async function getDocumentPage(
  viewer: KnowledgeViewer,
  vehicleId: string,
  documentId: string,
): Promise<DocumentPageDto | null> {
  const vehicle = await findVisibleVehicle(viewer, vehicleId);

  if (!vehicle) {
    return null;
  }

  const admin = isKnowledgeAdmin(viewer);
  const prisma = getPrismaClient();
  const document = await prisma.document.findFirst({
    where: {
      id: documentId,
      vehicleId,
      ...(admin ? {} : { isArchived: false }),
    },
    select: documentSelect,
  });

  if (!document) {
    return null;
  }

  const [versions, ruleDrafts, activeAttachments] = await Promise.all([
    prisma.documentVersion.findMany({
      where: { documentId },
      select: versionSelect,
      orderBy: { versionNumber: "desc" },
    }),
    prisma.ruleDraft.findMany({
      where: {
        documentVersion: { documentId },
        ...(admin ? {} : { status: "CONFIRMED" }),
      },
      select: ruleDraftSelect,
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    }),
    admin
      ? prisma.attachment.findMany({
          where: { vehicleId, status: "ACTIVE" },
          select: { id: true, originalName: true, mimeType: true },
          orderBy: { createdAt: "desc" },
          take: 100,
        })
      : Promise.resolve([]),
  ]);
  const latestParsed = versions.find(
    (version) => version.parseStatus === "PARSED",
  );
  const chunks = latestParsed
    ? await prisma.documentChunk.findMany({
        where: { versionId: latestParsed.id },
        select: {
          id: true,
          ordinal: true,
          pageNumber: true,
          sectionTitle: true,
          text: true,
        },
        orderBy: { ordinal: "asc" },
        take: 2000,
      })
    : [];

  return {
    vehicle: { id: vehicle.id, name: vehicle.name },
    canManage: admin,
    document: toDocumentDto(document),
    versions: versions.map(toVersionDto),
    chunksVersion: latestParsed
      ? { id: latestParsed.id, versionNumber: latestParsed.versionNumber }
      : null,
    chunks,
    ruleDrafts: ruleDrafts.map(toRuleDraftDto),
    activeAttachments,
  };
}

/** Returns the stored file only for viewers who may see its vehicle. */
export async function getAttachmentForDownload(
  viewer: KnowledgeViewer,
  attachmentId: string,
) {
  const attachment = await getPrismaClient().attachment.findFirst({
    where: {
      id: attachmentId,
      status: isKnowledgeAdmin(viewer)
        ? { in: ["ACTIVE", "ARCHIVED"] }
        : "ACTIVE",
      vehicle: knowledgeVehicleWhere(viewer),
    },
    select: {
      id: true,
      vehicleId: true,
      storageKey: true,
      originalName: true,
      mimeType: true,
      sizeBytes: true,
    },
  });

  return attachment;
}
