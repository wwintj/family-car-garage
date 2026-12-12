import "server-only";

import {
  AI_DRAFT_CONFIRM_STALE_MS,
  AI_DRAFT_IMAGE_MAX_BYTES,
  AI_DRAFT_IMAGE_TYPES,
  draftTargetHref,
  type AiDraftDetailDto,
  type AiDraftKindName,
  type AiDraftListItemDto,
  type AiDraftsPageDto,
} from "@/lib/ai-draft-types";
import { readSuggestion, summarizeSuggestion } from "@/lib/ai-draft-normalize";
import { AI_UNAVAILABLE_MESSAGES } from "@/lib/ai-tasks";
import { getPrismaClient } from "@/server/db/prisma";
import { listPartOptions } from "@/server/inventory/inventory-queries";
import { knowledgeVehicleWhere } from "@/server/knowledge/knowledge-actor";

import { getAiAssistantState } from "@/server/ai/ai-queries";

type Viewer = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
  status: "ACTIVE" | "DISABLED";
  mustChangePassword: boolean;
};

const listSelect = {
  id: true,
  kind: true,
  source: true,
  status: true,
  vehicleId: true,
  suggestion: true,
  warnings: true,
  targetType: true,
  targetId: true,
  createdAt: true,
  vehicle: { select: { name: true } },
  createdBy: { select: { displayName: true } },
} as const;

type ListRow = {
  id: string;
  kind: AiDraftKindName;
  source: "TEXT" | "IMAGE";
  status: AiDraftListItemDto["status"];
  vehicleId: string;
  suggestion: unknown;
  warnings: unknown;
  targetType: string | null;
  targetId: string | null;
  createdAt: Date;
  vehicle: { name: string };
  createdBy: { displayName: string };
};

function warningsOf(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function toListItem(row: ListRow): AiDraftListItemDto {
  return {
    id: row.id,
    kind: row.kind,
    source: row.source,
    status: row.status,
    vehicleId: row.vehicleId,
    vehicleName: row.vehicle.name,
    createdByName: row.createdBy.displayName,
    createdAt: row.createdAt.toISOString(),
    summary: summarizeSuggestion(readSuggestion(row.kind, row.suggestion)),
    warningCount: warningsOf(row.warnings).length,
    targetHref: draftTargetHref(row.vehicleId, row.targetType, row.targetId),
  };
}

/** Members see their own drafts; a super admin sees every visible draft. */
function draftWhere(viewer: Viewer) {
  return {
    ...(viewer.role === "SUPER_ADMIN" ? {} : { createdByUserId: viewer.id }),
    vehicle: knowledgeVehicleWhere(viewer),
  };
}

export async function getAiDraftsPage(
  viewer: Viewer,
  now: Date = new Date(),
): Promise<AiDraftsPageDto> {
  const prisma = getPrismaClient();
  const [textState, imageState, vehicles, drafts] = await Promise.all([
    getAiAssistantState(viewer, now, "DRAFT_GENERATION"),
    getAiAssistantState(viewer, now, "VISION_OCR"),
    prisma.vehicle.findMany({
      where: { ...knowledgeVehicleWhere(viewer), status: "ACTIVE" },
      select: {
        id: true,
        name: true,
        attachments: {
          where: {
            status: "ACTIVE",
            mimeType: { in: [...AI_DRAFT_IMAGE_TYPES] },
            sizeBytes: { lte: AI_DRAFT_IMAGE_MAX_BYTES },
          },
          select: { id: true, originalName: true, createdAt: true },
          orderBy: { createdAt: "desc" },
          take: 30,
        },
      },
      orderBy: { createdAt: "asc" },
      take: 50,
    }),
    prisma.aiDraft.findMany({
      where: draftWhere(viewer),
      select: listSelect,
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);

  const reasonState = !textState.available ? textState : imageState;
  return {
    aiReady: {
      text: textState.available,
      image: imageState.available,
      reason:
        !textState.available || !imageState.available
          ? reasonState.reason
            ? AI_UNAVAILABLE_MESSAGES[reasonState.reason]
            : null
          : null,
    },
    vehicles: vehicles.map((vehicle) => ({
      id: vehicle.id,
      name: vehicle.name,
      images: vehicle.attachments.map((file) => ({
        id: file.id,
        name: file.originalName,
        createdAt: file.createdAt.toISOString(),
      })),
    })),
    drafts: drafts.map((row) => toListItem(row as ListRow)),
  };
}

/** null → 404 (not yours, or the vehicle is no longer visible). */
export async function getAiDraftDetail(
  viewer: Viewer,
  draftId: string,
  now: Date = new Date(),
): Promise<AiDraftDetailDto | null> {
  const row = await getPrismaClient().aiDraft.findFirst({
    where: { id: draftId, ...draftWhere(viewer) },
    select: {
      ...listSelect,
      providerName: true,
      modelLabel: true,
      redactedCount: true,
      confirmStartedAt: true,
      confirmedAt: true,
      createdByUserId: true,
      attachment: { select: { id: true, originalName: true } },
      confirmedBy: { select: { displayName: true } },
    },
  });
  if (!row) return null;

  const base = toListItem(row as ListRow);
  const stale =
    row.status === "CONFIRMING" &&
    row.confirmStartedAt !== null &&
    now.getTime() - row.confirmStartedAt.getTime() >= AI_DRAFT_CONFIRM_STALE_MS;

  return {
    ...base,
    suggestion: readSuggestion(row.kind, row.suggestion),
    warnings: warningsOf(row.warnings),
    providerName: row.providerName,
    modelLabel: row.modelLabel,
    redactedCount: row.redactedCount,
    attachment: row.attachment
      ? { id: row.attachment.id, name: row.attachment.originalName }
      : null,
    confirmStartedAt: row.confirmStartedAt?.toISOString() ?? null,
    canRetryConfirm: stale,
    canAct: row.status === "PENDING" || stale,
    confirmedByName: row.confirmedBy?.displayName ?? null,
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    partOptions: row.kind === "PART_PURCHASE" ? await listPartOptions() : [],
  };
}
