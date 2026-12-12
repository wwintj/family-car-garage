import "server-only";

import { AuditAction, Prisma } from "@/generated/prisma/client";
import {
  readCandidates,
  type ModificationCandidate,
} from "@/lib/modification-types";
import { appendAuditLog } from "@/server/auth/audit";
import type { RequestContext } from "@/server/auth/request-context";
import { getPrismaClient } from "@/server/db/prisma";
import {
  lockKnowledgeActor,
  type KnowledgeActorSnapshot,
} from "@/server/knowledge/knowledge-actor";
import { KnowledgeError } from "@/server/knowledge/knowledge-errors";
import { VehicleSpecError } from "@/server/vehicle-specs/vehicle-spec-errors";
import { writeVehicleSpecLocked } from "@/server/vehicle-specs/vehicle-spec-management";

import {
  ModificationError,
  type ModificationErrorCode,
} from "./modification-errors";
import type {
  AddLinkInput,
  ApplyConfigInput,
  ModificationFieldsInput,
} from "./modification-validation";

export type ModificationMutationContext = KnowledgeActorSnapshot &
  RequestContext;

type Tx = Prisma.TransactionClient;

const SHARED_CODES = new Set<ModificationErrorCode>([
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "VEHICLE_NOT_FOUND",
  "VEHICLE_ARCHIVED",
]);

async function lockActor(
  tx: Tx,
  actor: ModificationMutationContext,
  vehicleId: string,
  options: { adminOnly: boolean; requireActiveVehicle: boolean },
) {
  try {
    return await lockKnowledgeActor(tx, actor, vehicleId, options);
  } catch (error) {
    if (
      error instanceof KnowledgeError &&
      SHARED_CODES.has(error.code as ModificationErrorCode)
    ) {
      throw new ModificationError(error.code as ModificationErrorCode);
    }
    throw error;
  }
}

function audit(
  tx: Tx,
  actor: ModificationMutationContext,
  targetId: string,
  metadata: Record<string, unknown>,
) {
  return appendAuditLog(
    {
      actorUserId: actor.userId,
      action: AuditAction.MODIFICATION_CHANGED,
      targetType: "ModificationProject",
      targetId,
      metadata,
      ipAddress: actor.ipAddress,
    },
    tx,
  );
}

async function lockProject(tx: Tx, projectId: string, vehicleId: string) {
  const [row] = await tx.$queryRaw<Array<{ id: string; vehicleId: string }>>(
    Prisma.sql`SELECT id, vehicleId FROM \`ModificationProject\`
      WHERE id = ${projectId} FOR UPDATE`,
  );
  if (!row || row.vehicleId !== vehicleId) {
    throw new ModificationError("NOT_FOUND");
  }
}

function sameDecimal(left: unknown, right: string | null): boolean {
  if (left === null || left === undefined) return right === null;
  if (right === null) return false;
  return new Prisma.Decimal(String(left)).equals(new Prisma.Decimal(right));
}

/** Candidates that name a part must name one that exists. */
async function assertCandidateParts(
  tx: Tx,
  candidates: readonly ModificationCandidate[],
) {
  const partIds = [
    ...new Set(candidates.flatMap((c) => (c.partId ? [c.partId] : []))),
  ];
  if (partIds.length === 0) return;
  const count = await tx.part.count({ where: { id: { in: partIds } } });
  if (count !== partIds.length) {
    throw new ModificationError("TARGET_NOT_USABLE", "候选里的零件不存在");
  }
}

function versionData(fields: ModificationFieldsInput) {
  return {
    title: fields.title,
    goal: fields.goal,
    status: fields.status,
    budget: fields.budget,
    candidates: fields.candidates as unknown as Prisma.InputJsonValue,
    compliance: fields.compliance,
    complianceNote: fields.complianceNote,
    warrantyImpact: fields.warrantyImpact,
    warrantyNote: fields.warrantyNote,
    notes: fields.notes,
  };
}

/** Member with access: start a modification plan. */
export async function createModification(
  actor: ModificationMutationContext,
  vehicleId: string,
  fields: ModificationFieldsInput,
) {
  return getPrismaClient().$transaction(async (tx) => {
    await lockActor(tx, actor, vehicleId, {
      adminOnly: false,
      requireActiveVehicle: true,
    });
    await assertCandidateParts(tx, fields.candidates);

    const project = await tx.modificationProject.create({
      data: { vehicleId, createdByUserId: actor.userId },
      select: { id: true },
    });
    await tx.modificationProjectVersion.create({
      data: {
        projectId: project.id,
        versionNumber: 1,
        ...versionData(fields),
        createdByUserId: actor.userId,
      },
    });
    await audit(tx, actor, project.id, {
      vehicleId,
      change: "created",
      status: fields.status,
      versionNumber: 1,
    });
    return { projectId: project.id };
  });
}

/** Member with access: append a version of the plan (status, choices…). */
export async function updateModification(
  actor: ModificationMutationContext,
  vehicleId: string,
  projectId: string,
  input: { fields: ModificationFieldsInput; reason: string | null },
) {
  return getPrismaClient().$transaction(async (tx) => {
    await lockActor(tx, actor, vehicleId, {
      adminOnly: false,
      requireActiveVehicle: true,
    });
    await lockProject(tx, projectId, vehicleId);
    const latest = await tx.modificationProjectVersion.findFirstOrThrow({
      where: { projectId },
      orderBy: { versionNumber: "desc" },
    });
    const next = input.fields;
    const unchanged =
      latest.title === next.title &&
      latest.goal === next.goal &&
      latest.status === next.status &&
      sameDecimal(latest.budget, next.budget) &&
      JSON.stringify(readCandidates(latest.candidates)) ===
        JSON.stringify(readCandidates(next.candidates)) &&
      latest.compliance === next.compliance &&
      latest.complianceNote === next.complianceNote &&
      latest.warrantyImpact === next.warrantyImpact &&
      latest.warrantyNote === next.warrantyNote &&
      latest.notes === next.notes;
    if (unchanged) throw new ModificationError("NO_CHANGES");
    await assertCandidateParts(tx, next.candidates);

    const versionNumber = latest.versionNumber + 1;
    await tx.modificationProjectVersion.create({
      data: {
        projectId,
        versionNumber,
        ...versionData(next),
        reason: input.reason ?? "更新改装计划",
        createdByUserId: actor.userId,
      },
    });
    await audit(tx, actor, projectId, {
      vehicleId,
      change: "edited",
      status: next.status,
      previousStatus: latest.status,
      versionNumber,
    });
    return { projectId, versionNumber };
  });
}

type LinkTarget = Pick<
  Prisma.ModificationLinkUncheckedCreateInput,
  "serviceRecordId" | "installationId" | "attachmentId" | "ruleId"
>;

/** Checks the target belongs to this vehicle and returns its column. */
async function linkTarget(
  tx: Tx,
  vehicleId: string,
  input: AddLinkInput,
): Promise<LinkTarget> {
  const bad = () => new ModificationError("TARGET_NOT_USABLE");
  switch (input.kind) {
    case "SERVICE_RECORD": {
      const row = await tx.serviceRecord.findUnique({
        where: { id: input.targetId },
        select: { vehicleId: true },
      });
      if (row?.vehicleId !== vehicleId) throw bad();
      return { serviceRecordId: input.targetId };
    }
    case "INSTALLATION": {
      const row = await tx.partInstallation.findUnique({
        where: { id: input.targetId },
        select: { vehicleId: true, voidedAt: true },
      });
      if (row?.vehicleId !== vehicleId || row.voidedAt) throw bad();
      return { installationId: input.targetId };
    }
    case "PHOTO_BEFORE":
    case "PHOTO_AFTER":
    case "ATTACHMENT": {
      const row = await tx.attachment.findUnique({
        where: { id: input.targetId },
        select: { vehicleId: true, status: true, mimeType: true },
      });
      if (row?.vehicleId !== vehicleId || row.status !== "ACTIVE") throw bad();
      if (input.kind !== "ATTACHMENT" && !row.mimeType.startsWith("image/")) {
        throw new ModificationError("TARGET_NOT_USABLE", "照片需为图片附件");
      }
      return { attachmentId: input.targetId };
    }
    case "MAINTENANCE_RULE": {
      const row = await tx.maintenanceRule.findUnique({
        where: { id: input.targetId },
        select: { vehicleId: true },
      });
      if (row?.vehicleId !== vehicleId) throw bad();
      return { ruleId: input.targetId };
    }
  }
}

/** Member with access: link a record, installation, photo or rule. */
export async function addModificationLink(
  actor: ModificationMutationContext,
  vehicleId: string,
  projectId: string,
  input: AddLinkInput,
) {
  return getPrismaClient().$transaction(async (tx) => {
    await lockActor(tx, actor, vehicleId, {
      adminOnly: false,
      requireActiveVehicle: true,
    });
    await lockProject(tx, projectId, vehicleId);
    const target = await linkTarget(tx, vehicleId, input);

    const duplicate = await tx.modificationLink.findFirst({
      where: { projectId, kind: input.kind, voidedAt: null, ...target },
      select: { id: true },
    });
    if (duplicate) throw new ModificationError("ALREADY_LINKED");

    const link = await tx.modificationLink.create({
      data: {
        projectId,
        kind: input.kind,
        ...target,
        note: input.note,
        createdByUserId: actor.userId,
      },
      select: { id: true },
    });
    await audit(tx, actor, projectId, {
      vehicleId,
      change: "linked",
      linkId: link.id,
      kind: input.kind,
    });
    return { linkId: link.id };
  });
}

/** Super admin: void a link once, with a reason. */
export async function voidModificationLink(
  actor: ModificationMutationContext,
  linkId: string,
  reason: string,
  now: Date = new Date(),
) {
  const found = await getPrismaClient().modificationLink.findUnique({
    where: { id: linkId },
    select: { projectId: true, project: { select: { vehicleId: true } } },
  });
  if (!found) throw new ModificationError("NOT_FOUND");
  const vehicleId = found.project.vehicleId;

  return getPrismaClient().$transaction(async (tx) => {
    await lockActor(tx, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: false,
    });
    await lockProject(tx, found.projectId, vehicleId);
    const link = await tx.modificationLink.findUniqueOrThrow({
      where: { id: linkId },
      select: { voidedAt: true, kind: true },
    });
    if (link.voidedAt) throw new ModificationError("ALREADY_VOIDED");

    await tx.modificationLink.update({
      where: { id: linkId },
      data: { voidedAt: now, voidedByUserId: actor.userId, voidReason: reason },
    });
    await audit(tx, actor, found.projectId, {
      vehicleId,
      change: "link-voided",
      linkId,
      kind: link.kind,
    });
    return { linkId };
  });
}

/** Custom keys keep the label they were created with. */
async function customLabelOf(
  tx: Tx,
  vehicleId: string,
  key: string,
): Promise<string | null> {
  if (!key.startsWith("custom.")) return null;
  const version = await tx.vehicleSpecificationVersion.findFirst({
    where: { specification: { vehicleId, key }, customLabel: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { customLabel: true },
  });
  if (!version) {
    throw new ModificationError("SPEC_REJECTED", `${key}：自定义参数不存在`);
  }
  return version.customLabel;
}

const SPEC_MESSAGES: Record<string, string> = {
  SPEC_NOT_FOUND: "自定义参数不存在",
  SPEC_NOT_APPLICABLE: "这个参数不适用于这辆车的动力类型",
  TOO_MANY_SPECS: "参数数量已达上限",
  NO_CHANGES: "当前值没有变化",
  VERSION_CONFLICT: "参数刚被修改，请刷新后重试",
};

function specFailure(error: unknown, key: string): never {
  if (error instanceof VehicleSpecError) {
    throw new ModificationError(
      "SPEC_REJECTED",
      `${key}：${SPEC_MESSAGES[error.code] ?? error.code}`,
    );
  }
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    throw new ModificationError(
      "SPEC_REJECTED",
      SPEC_MESSAGES.VERSION_CONFLICT,
    );
  }
  throw error;
}

/**
 * Super admin: update the vehicle's current configuration from a project in
 * one transaction. The factory value stays in ORIGINAL scope; when it was
 * never recorded and a value is given, it is kept first. Every current
 * version written is linked to the project. Reverting is the same call with
 * the factory values.
 */
export async function applyModificationConfig(
  actor: ModificationMutationContext,
  vehicleId: string,
  projectId: string,
  input: ApplyConfigInput,
) {
  return getPrismaClient().$transaction(async (tx) => {
    await lockActor(tx, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: true,
    });
    await lockProject(tx, projectId, vehicleId);
    const [vehicle, project] = await Promise.all([
      tx.vehicle.findUniqueOrThrow({
        where: { id: vehicleId },
        select: { id: true, powertrain: true },
      }),
      tx.modificationProjectVersion.findFirstOrThrow({
        where: { projectId },
        orderBy: { versionNumber: "desc" },
        select: { title: true },
      }),
    ]);

    const written: { key: string; versionId: string; backfilled: boolean }[] =
      [];
    for (const change of input.changes) {
      let backfilled = false;
      const customLabel = await customLabelOf(tx, vehicleId, change.key);
      if (change.originalValue !== null) {
        const original = await tx.vehicleSpecification.findUnique({
          where: {
            vehicleId_scope_key: {
              vehicleId,
              scope: "ORIGINAL",
              key: change.key,
            },
          },
          select: {
            versions: {
              orderBy: { versionNumber: "desc" },
              take: 1,
              select: { isRemoved: true },
            },
          },
        });
        const missing = !original || original.versions[0]?.isRemoved !== false;
        if (missing) {
          try {
            await writeVehicleSpecLocked(tx, {
              actorUserId: actor.userId,
              ipAddress: actor.ipAddress,
              vehicle,
              input: {
                action: "set",
                scope: "ORIGINAL",
                key: change.key,
                value: change.originalValue,
                unit: change.originalUnit,
                customLabel,
                source: "MANUAL",
                sourceNote:
                  `改装前原厂值，随改装项目补录：${project.title}`.slice(
                    0,
                    300,
                  ),
                confirmation: "UNCONFIRMED",
                reason: input.reason,
              },
              auditMetadata: { modificationProjectId: projectId },
            });
          } catch (error) {
            specFailure(error, change.key);
          }
          backfilled = true;
        }
      }

      let current;
      try {
        current = await writeVehicleSpecLocked(tx, {
          actorUserId: actor.userId,
          ipAddress: actor.ipAddress,
          vehicle,
          input: {
            action: "set",
            scope: "CURRENT",
            key: change.key,
            value: change.value,
            unit: change.unit,
            customLabel,
            source: "OTHER",
            sourceNote: `改装：${project.title}`.slice(0, 300),
            confirmation: input.confirmation,
            reason: input.reason,
          },
          auditMetadata: { modificationProjectId: projectId },
        });
      } catch (error) {
        specFailure(error, change.key);
      }

      await tx.modificationLink.create({
        data: {
          projectId,
          kind: "SPEC_CHANGE",
          specVersionId: current.versionId,
          note: input.reason.slice(0, 300),
          createdByUserId: actor.userId,
        },
      });
      written.push({
        key: change.key,
        versionId: current.versionId,
        backfilled,
      });
    }

    await audit(tx, actor, projectId, {
      vehicleId,
      change: "config-applied",
      keys: written.map((entry) => entry.key),
      backfilled: written.filter((e) => e.backfilled).map((e) => e.key),
    });
    return { changes: written };
  });
}
