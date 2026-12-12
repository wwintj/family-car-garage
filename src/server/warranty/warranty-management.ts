import "server-only";

import { AuditAction, Prisma } from "@/generated/prisma/client";
import {
  businessDateOf,
  businessDateToDateColumn,
  dateColumnToBusinessDate,
} from "@/lib/business-date";
import {
  packageUseBlocker,
  remainingUses,
  type TermInput,
} from "@/lib/warranty-types";
import { appendAuditLog } from "@/server/auth/audit";
import type { RequestContext } from "@/server/auth/request-context";
import { getPrismaClient } from "@/server/db/prisma";
import { lockServiceRecordRow } from "@/server/db/row-locks";
import { INVENTORY_TRANSACTION_OPTIONS } from "@/server/inventory/inventory-actor";
import {
  lockKnowledgeActor,
  type KnowledgeActorSnapshot,
} from "@/server/knowledge/knowledge-actor";
import { KnowledgeError } from "@/server/knowledge/knowledge-errors";

import { WarrantyError, type WarrantyErrorCode } from "./warranty-errors";
import type {
  CoverageInput,
  CreateClaimInput,
  PackageFields,
  PolicyFields,
  UpdateClaimInput,
} from "./warranty-validation";

export type WarrantyMutationContext = KnowledgeActorSnapshot & RequestContext;

type Tx = Prisma.TransactionClient;

const SHARED_CODES = new Set<WarrantyErrorCode>([
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "VEHICLE_NOT_FOUND",
  "VEHICLE_ARCHIVED",
]);

/**
 * READ COMMITTED like stock writes: after waiting for a package lock, the
 * next transaction must see the uses the previous one committed.
 */
function transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
  return getPrismaClient().$transaction(run, INVENTORY_TRANSACTION_OPTIONS);
}

/** Session → user → vehicle → vehicle access, the project's lock order. */
export async function lockWarrantyActor(
  tx: Tx,
  actor: WarrantyMutationContext,
  vehicleId: string,
  options: { adminOnly: boolean; requireActiveVehicle: boolean },
) {
  try {
    return await lockKnowledgeActor(tx, actor, vehicleId, options);
  } catch (error) {
    if (
      error instanceof KnowledgeError &&
      SHARED_CODES.has(error.code as WarrantyErrorCode)
    ) {
      throw new WarrantyError(error.code as WarrantyErrorCode);
    }
    throw error;
  }
}

function audit(
  tx: Tx,
  actor: WarrantyMutationContext,
  action: AuditAction,
  targetType: string,
  targetId: string,
  metadata: Record<string, unknown>,
) {
  return appendAuditLog(
    {
      actorUserId: actor.userId,
      action,
      targetType,
      targetId,
      metadata,
      ipAddress: actor.ipAddress,
    },
    tx,
  );
}

const dateOrNull = (value: string | null) =>
  value === null ? null : businessDateToDateColumn(value);
const dateText = (value: Date | null) =>
  value === null ? null : dateColumnToBusinessDate(value);
const decimalText = (value: unknown) =>
  value === null || value === undefined ? null : String(value);

function sameDecimal(left: unknown, right: string | null): boolean {
  if (left === null || left === undefined) return right === null;
  if (right === null) return false;
  return new Prisma.Decimal(String(left)).equals(new Prisma.Decimal(right));
}

async function assertAttachment(
  tx: Tx,
  vehicleId: string,
  attachmentId: string | null,
) {
  if (attachmentId === null) return;
  const file = await tx.attachment.findUnique({
    where: { id: attachmentId },
    select: { vehicleId: true, status: true },
  });
  if (!file || file.vehicleId !== vehicleId || file.status !== "ACTIVE") {
    throw new WarrantyError("ATTACHMENT_NOT_USABLE");
  }
}

/** Locks header rows of one table in id order (no lock cycles). */
async function lockRows(
  tx: Tx,
  table:
    "WarrantyPolicy" | "ServicePackage" | "WarrantyClaim" | "ServiceCoverage",
  ids: readonly string[],
): Promise<Array<{ id: string; vehicleId: string }>> {
  if (ids.length === 0) return [];
  const sorted = [...new Set(ids)].sort();
  // For coverages the owner column is the service record, not the vehicle.
  const owner =
    table === "ServiceCoverage"
      ? Prisma.sql`serviceRecordId AS vehicleId`
      : Prisma.sql`vehicleId`;
  return tx.$queryRaw<Array<{ id: string; vehicleId: string }>>(
    Prisma.sql`SELECT id, ${owner} FROM ${Prisma.raw(`\`${table}\``)}
      WHERE id IN (${Prisma.join(sorted)}) ORDER BY id FOR UPDATE`,
  );
}

async function lockOwnHeader(
  tx: Tx,
  table: "WarrantyPolicy" | "ServicePackage" | "WarrantyClaim",
  id: string,
  vehicleId: string,
) {
  const [row] = await lockRows(tx, table, [id]);
  if (!row || row.vehicleId !== vehicleId) {
    throw new WarrantyError("NOT_FOUND");
  }
}

// ---------------------------------------------------------------- policies

function policyData(fields: PolicyFields) {
  return {
    kind: fields.kind,
    title: fields.title,
    provider: fields.provider,
    contractNumber: fields.contractNumber,
    startsOn: dateOrNull(fields.startsOn),
    endsOn: dateOrNull(fields.endsOn),
    startOdometerKm: fields.startOdometerKm,
    endOdometerKm: fields.endOdometerKm,
    coverage: fields.coverage,
    exclusions: fields.exclusions,
    confirmation: fields.confirmation,
    confirmationNote: fields.confirmationNote,
    attachmentId: fields.attachmentId,
    notes: fields.notes,
  } as const;
}

/** Super admin: register a warranty or extended warranty. */
export async function createWarrantyPolicy(
  actor: WarrantyMutationContext,
  vehicleId: string,
  fields: PolicyFields,
) {
  return transaction(async (tx) => {
    await lockWarrantyActor(tx, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: true,
    });
    await assertAttachment(tx, vehicleId, fields.attachmentId);

    const policy = await tx.warrantyPolicy.create({
      data: { vehicleId, createdByUserId: actor.userId },
      select: { id: true },
    });
    await tx.warrantyPolicyVersion.create({
      data: {
        policyId: policy.id,
        versionNumber: 1,
        ...policyData(fields),
        createdByUserId: actor.userId,
      },
    });
    await audit(
      tx,
      actor,
      AuditAction.WARRANTY_POLICY_CHANGED,
      "WarrantyPolicy",
      policy.id,
      {
        vehicleId,
        change: "created",
        kind: fields.kind,
        versionNumber: 1,
      },
    );
    return { policyId: policy.id };
  });
}

async function latestPolicyVersion(tx: Tx, policyId: string) {
  return tx.warrantyPolicyVersion.findFirstOrThrow({
    where: { policyId },
    orderBy: { versionNumber: "desc" },
  });
}

/** Super admin: append a version (edit or void) of a warranty. */
export async function changeWarrantyPolicy(
  actor: WarrantyMutationContext,
  vehicleId: string,
  policyId: string,
  change:
    { fields: PolicyFields; reason: string } | { void: true; reason: string },
) {
  return transaction(async (tx) => {
    await lockWarrantyActor(tx, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: false,
    });
    await lockOwnHeader(tx, "WarrantyPolicy", policyId, vehicleId);
    const latest = await latestPolicyVersion(tx, policyId);
    if (latest.isVoided) throw new WarrantyError("ALREADY_VOIDED");

    let data: ReturnType<typeof policyData> & { isVoided: boolean };
    if ("void" in change) {
      data = {
        kind: latest.kind,
        title: latest.title,
        provider: latest.provider,
        contractNumber: latest.contractNumber,
        startsOn: latest.startsOn,
        endsOn: latest.endsOn,
        startOdometerKm: decimalText(latest.startOdometerKm),
        endOdometerKm: decimalText(latest.endOdometerKm),
        coverage: latest.coverage,
        exclusions: latest.exclusions,
        confirmation: latest.confirmation,
        confirmationNote: latest.confirmationNote,
        attachmentId: latest.attachmentId,
        notes: latest.notes,
        isVoided: true,
      };
    } else {
      const next = policyData(change.fields);
      if (next.attachmentId !== latest.attachmentId) {
        await assertAttachment(tx, vehicleId, next.attachmentId);
      }
      const unchanged =
        next.kind === latest.kind &&
        next.title === latest.title &&
        next.provider === latest.provider &&
        next.contractNumber === latest.contractNumber &&
        dateText(next.startsOn) === dateText(latest.startsOn) &&
        dateText(next.endsOn) === dateText(latest.endsOn) &&
        sameDecimal(latest.startOdometerKm, next.startOdometerKm) &&
        sameDecimal(latest.endOdometerKm, next.endOdometerKm) &&
        next.coverage === latest.coverage &&
        next.exclusions === latest.exclusions &&
        next.confirmation === latest.confirmation &&
        next.confirmationNote === latest.confirmationNote &&
        next.attachmentId === latest.attachmentId &&
        next.notes === latest.notes;
      if (unchanged) throw new WarrantyError("NO_CHANGES");
      data = { ...next, isVoided: false };
    }

    const versionNumber = latest.versionNumber + 1;
    await tx.warrantyPolicyVersion.create({
      data: {
        policyId,
        versionNumber,
        ...data,
        reason: change.reason,
        createdByUserId: actor.userId,
      },
    });
    await audit(
      tx,
      actor,
      AuditAction.WARRANTY_POLICY_CHANGED,
      "WarrantyPolicy",
      policyId,
      {
        vehicleId,
        change: "void" in change ? "voided" : "edited",
        versionNumber,
      },
    );
    return { policyId, versionNumber };
  });
}

// ---------------------------------------------------------------- packages

function packageData(fields: PackageFields) {
  return {
    name: fields.name,
    provider: fields.provider,
    purchasedOn: dateOrNull(fields.purchasedOn),
    pricePaid: fields.pricePaid,
    validFrom: dateOrNull(fields.validFrom),
    validUntil: dateOrNull(fields.validUntil),
    mileageLimitKm: fields.mileageLimitKm,
    confirmation: fields.confirmation,
    attachmentId: fields.attachmentId,
    notes: fields.notes,
  } as const;
}

/** Super admin: register a prepaid package with its entitlements. */
export async function createServicePackage(
  actor: WarrantyMutationContext,
  vehicleId: string,
  input: { fields: PackageFields; items: { name: string; quantity: number }[] },
) {
  return transaction(async (tx) => {
    await lockWarrantyActor(tx, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: true,
    });
    await assertAttachment(tx, vehicleId, input.fields.attachmentId);

    const pack = await tx.servicePackage.create({
      data: { vehicleId, createdByUserId: actor.userId },
      select: { id: true },
    });
    await tx.servicePackageVersion.create({
      data: {
        packageId: pack.id,
        versionNumber: 1,
        ...packageData(input.fields),
        createdByUserId: actor.userId,
      },
    });
    await tx.servicePackageItem.createMany({
      data: input.items.map((item) => ({
        packageId: pack.id,
        name: item.name,
        quantity: item.quantity,
      })),
    });
    await audit(
      tx,
      actor,
      AuditAction.SERVICE_PACKAGE_CHANGED,
      "ServicePackage",
      pack.id,
      {
        vehicleId,
        change: "created",
        itemCount: input.items.length,
        versionNumber: 1,
      },
    );
    return { packageId: pack.id };
  });
}

/** Super admin: append a version (edit or void) of a package. */
export async function changeServicePackage(
  actor: WarrantyMutationContext,
  vehicleId: string,
  packageId: string,
  change:
    { fields: PackageFields; reason: string } | { void: true; reason: string },
) {
  return transaction(async (tx) => {
    await lockWarrantyActor(tx, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: false,
    });
    await lockOwnHeader(tx, "ServicePackage", packageId, vehicleId);
    const latest = await tx.servicePackageVersion.findFirstOrThrow({
      where: { packageId },
      orderBy: { versionNumber: "desc" },
    });
    if (latest.isVoided) throw new WarrantyError("ALREADY_VOIDED");

    let data: ReturnType<typeof packageData> & { isVoided: boolean };
    if ("void" in change) {
      data = {
        name: latest.name,
        provider: latest.provider,
        purchasedOn: latest.purchasedOn,
        pricePaid: decimalText(latest.pricePaid),
        validFrom: latest.validFrom,
        validUntil: latest.validUntil,
        mileageLimitKm: decimalText(latest.mileageLimitKm),
        confirmation: latest.confirmation,
        attachmentId: latest.attachmentId,
        notes: latest.notes,
        isVoided: true,
      };
    } else {
      const next = packageData(change.fields);
      if (next.attachmentId !== latest.attachmentId) {
        await assertAttachment(tx, vehicleId, next.attachmentId);
      }
      const unchanged =
        next.name === latest.name &&
        next.provider === latest.provider &&
        dateText(next.purchasedOn) === dateText(latest.purchasedOn) &&
        sameDecimal(latest.pricePaid, next.pricePaid) &&
        dateText(next.validFrom) === dateText(latest.validFrom) &&
        dateText(next.validUntil) === dateText(latest.validUntil) &&
        sameDecimal(latest.mileageLimitKm, next.mileageLimitKm) &&
        next.confirmation === latest.confirmation &&
        next.attachmentId === latest.attachmentId &&
        next.notes === latest.notes;
      if (unchanged) throw new WarrantyError("NO_CHANGES");
      data = { ...next, isVoided: false };
    }

    const versionNumber = latest.versionNumber + 1;
    await tx.servicePackageVersion.create({
      data: {
        packageId,
        versionNumber,
        ...data,
        reason: change.reason,
        createdByUserId: actor.userId,
      },
    });
    await audit(
      tx,
      actor,
      AuditAction.SERVICE_PACKAGE_CHANGED,
      "ServicePackage",
      packageId,
      {
        vehicleId,
        change: "void" in change ? "voided" : "edited",
        versionNumber,
      },
    );
    return { packageId, versionNumber };
  });
}

// ------------------------------------------------------------------ claims

async function assertRecordOfVehicle(
  tx: Tx,
  vehicleId: string,
  serviceRecordId: string | null,
) {
  if (serviceRecordId === null) return;
  const record = await tx.serviceRecord.findUnique({
    where: { id: serviceRecordId },
    select: { vehicleId: true },
  });
  if (!record || record.vehicleId !== vehicleId) {
    throw new WarrantyError("RECORD_NOT_USABLE");
  }
}

async function assertPolicyUsable(tx: Tx, vehicleId: string, policyId: string) {
  const policy = await tx.warrantyPolicy.findUnique({
    where: { id: policyId },
    select: {
      vehicleId: true,
      versions: {
        orderBy: { versionNumber: "desc" },
        take: 1,
        select: { isVoided: true },
      },
    },
  });
  if (
    !policy ||
    policy.vehicleId !== vehicleId ||
    policy.versions[0]?.isVoided
  ) {
    throw new WarrantyError("POLICY_NOT_USABLE");
  }
}

/** Member with access: report a warranty claim. */
export async function createWarrantyClaim(
  actor: WarrantyMutationContext,
  vehicleId: string,
  input: CreateClaimInput,
) {
  return transaction(async (tx) => {
    await lockWarrantyActor(tx, actor, vehicleId, {
      adminOnly: false,
      requireActiveVehicle: true,
    });
    if (input.policyId) await assertPolicyUsable(tx, vehicleId, input.policyId);
    await assertRecordOfVehicle(tx, vehicleId, input.serviceRecordId);

    const claim = await tx.warrantyClaim.create({
      data: {
        vehicleId,
        policyId: input.policyId,
        serviceRecordId: input.serviceRecordId,
        createdByUserId: actor.userId,
      },
      select: { id: true },
    });
    await tx.warrantyClaimVersion.create({
      data: {
        claimId: claim.id,
        versionNumber: 1,
        reportedOn: businessDateToDateColumn(input.reportedOn),
        issue: input.issue,
        status: input.status,
        approvedAmount: input.approvedAmount,
        ownerPaid: input.ownerPaid,
        notes: input.notes,
        createdByUserId: actor.userId,
      },
    });
    await audit(
      tx,
      actor,
      AuditAction.WARRANTY_CLAIM_CHANGED,
      "WarrantyClaim",
      claim.id,
      {
        vehicleId,
        change: "created",
        status: input.status,
        versionNumber: 1,
      },
    );
    return { claimId: claim.id };
  });
}

/** Member with access: append a status version of a claim. */
export async function updateWarrantyClaim(
  actor: WarrantyMutationContext,
  vehicleId: string,
  claimId: string,
  input: UpdateClaimInput,
) {
  return transaction(async (tx) => {
    await lockWarrantyActor(tx, actor, vehicleId, {
      adminOnly: false,
      requireActiveVehicle: false,
    });
    await lockOwnHeader(tx, "WarrantyClaim", claimId, vehicleId);
    const latest = await tx.warrantyClaimVersion.findFirstOrThrow({
      where: { claimId },
      orderBy: { versionNumber: "desc" },
    });
    const unchanged =
      dateColumnToBusinessDate(latest.reportedOn) === input.reportedOn &&
      latest.issue === input.issue &&
      latest.status === input.status &&
      sameDecimal(latest.approvedAmount, input.approvedAmount) &&
      sameDecimal(latest.ownerPaid, input.ownerPaid) &&
      latest.notes === input.notes;
    if (unchanged) throw new WarrantyError("NO_CHANGES");

    const versionNumber = latest.versionNumber + 1;
    await tx.warrantyClaimVersion.create({
      data: {
        claimId,
        versionNumber,
        reportedOn: businessDateToDateColumn(input.reportedOn),
        issue: input.issue,
        status: input.status,
        approvedAmount: input.approvedAmount,
        ownerPaid: input.ownerPaid,
        notes: input.notes,
        createdByUserId: actor.userId,
      },
    });
    await audit(
      tx,
      actor,
      AuditAction.WARRANTY_CLAIM_CHANGED,
      "WarrantyClaim",
      claimId,
      {
        vehicleId,
        change: "status",
        status: input.status,
        versionNumber,
      },
    );
    return { claimId, versionNumber };
  });
}

// ---------------------------------------------------------------- coverage

/** The service's own date and odometer decide whether a package applies. */
async function serviceMoment(tx: Tx, serviceRecordId: string) {
  const version = await tx.serviceRecordVersion.findFirstOrThrow({
    where: { serviceRecordId },
    orderBy: { versionNumber: "desc" },
    select: { occurredAt: true, odometerKm: true },
  });
  return {
    date: businessDateOf(version.occurredAt),
    km: decimalText(version.odometerKm),
  };
}

function packageTerm(version: {
  validFrom: Date | null;
  validUntil: Date | null;
  mileageLimitKm: unknown;
  isVoided: boolean;
}): TermInput {
  return {
    startsOn: dateText(version.validFrom),
    endsOn: dateText(version.validUntil),
    endKm: decimalText(version.mileageLimitKm),
    isVoided: version.isVoided,
  };
}

const BLOCKER_TEXT = {
  VOIDED: "套餐已作废",
  NOT_STARTED: "维修日期早于套餐生效日期",
  EXPIRED: "维修日期已超过套餐有效期",
  MILEAGE_EXCEEDED: "维修里程已超过套餐里程上限",
} as const;

/**
 * Records who bore the cost of a service, inside the caller's transaction,
 * after the actor, vehicle and record were checked under lock. Package uses
 * lock each package (id order), then count uses already committed, so two
 * services can never use the last entitlement twice. Used by work orders.
 */
export async function addCoveragesLocked(
  tx: Tx,
  actor: WarrantyMutationContext,
  vehicleId: string,
  serviceRecordId: string,
  inputs: readonly CoverageInput[],
): Promise<string[]> {
  if (inputs.length === 0) return [];

  // Service items must belong to this record.
  const itemIds = [
    ...new Set(
      inputs.flatMap((input) =>
        input.serviceItemId ? [input.serviceItemId] : [],
      ),
    ),
  ];
  if (itemIds.length > 0) {
    const items = await tx.serviceItem.findMany({
      where: { id: { in: itemIds } },
      select: { serviceRecordId: true },
    });
    if (
      items.length !== itemIds.length ||
      items.some((item) => item.serviceRecordId !== serviceRecordId)
    ) {
      throw new WarrantyError("RECORD_NOT_USABLE");
    }
  }

  // Warranties and claims must belong to this vehicle.
  for (const policyId of new Set(
    inputs.flatMap((i) => (i.policyId ? [i.policyId] : [])),
  )) {
    await assertPolicyUsable(tx, vehicleId, policyId);
  }
  const claimIds = [
    ...new Set(inputs.flatMap((i) => (i.claimId ? [i.claimId] : []))),
  ];
  if (claimIds.length > 0) {
    const claims = await tx.warrantyClaim.findMany({
      where: { id: { in: claimIds } },
      select: { vehicleId: true, policyId: true },
    });
    if (
      claims.length !== claimIds.length ||
      claims.some((c) => c.vehicleId !== vehicleId)
    ) {
      throw new WarrantyError("POLICY_NOT_USABLE");
    }
  }

  // Package entitlements: lock packages, then check validity and what is left.
  const packageItemIds = [
    ...new Set(
      inputs.flatMap((i) => (i.packageItemId ? [i.packageItemId] : [])),
    ),
  ];
  if (packageItemIds.length > 0) {
    const entitlements = await tx.servicePackageItem.findMany({
      where: { id: { in: packageItemIds } },
      select: { id: true, name: true, quantity: true, packageId: true },
    });
    if (entitlements.length !== packageItemIds.length) {
      throw new WarrantyError("PACKAGE_NOT_USABLE", "套餐权益不存在");
    }
    const packages = await lockRows(
      tx,
      "ServicePackage",
      entitlements.map((e) => e.packageId),
    );
    if (packages.some((p) => p.vehicleId !== vehicleId)) {
      throw new WarrantyError("PACKAGE_NOT_USABLE", "套餐不属于这辆车");
    }

    const moment = await serviceMoment(tx, serviceRecordId);
    for (const pack of packages) {
      const latest = await tx.servicePackageVersion.findFirstOrThrow({
        where: { packageId: pack.id },
        orderBy: { versionNumber: "desc" },
      });
      const blocker = packageUseBlocker(
        packageTerm(latest),
        moment.date,
        moment.km,
      );
      if (blocker) {
        throw new WarrantyError(
          "PACKAGE_NOT_USABLE",
          `${latest.name}：${BLOCKER_TEXT[blocker]}`,
        );
      }
    }

    const used = await tx.serviceCoverage.groupBy({
      by: ["packageItemId"],
      where: { packageItemId: { in: packageItemIds }, voidedAt: null },
      _sum: { quantity: true },
    });
    const usedBy = new Map(
      used.map((row) => [row.packageItemId, row._sum.quantity ?? 0]),
    );
    for (const entitlement of entitlements) {
      const wanted = inputs
        .filter((input) => input.packageItemId === entitlement.id)
        .reduce((sum, input) => sum + input.quantity, 0);
      const left = remainingUses(
        entitlement.quantity,
        usedBy.get(entitlement.id) ?? 0,
      );
      if (wanted > left) {
        throw new WarrantyError(
          "PACKAGE_EXHAUSTED",
          `${entitlement.name} 剩余 ${left} 次，本次需要 ${wanted} 次`,
        );
      }
    }
  }

  const ids: string[] = [];
  for (const input of inputs) {
    const coverage = await tx.serviceCoverage.create({
      data: {
        serviceRecordId,
        serviceItemId: input.serviceItemId,
        kind: input.kind,
        packageItemId: input.packageItemId,
        policyId: input.policyId,
        claimId: input.claimId,
        quantity: input.quantity,
        estimatedValue: input.estimatedValue,
        notes: input.notes,
        createdByUserId: actor.userId,
      },
      select: { id: true },
    });
    ids.push(coverage.id);
  }
  await audit(
    tx,
    actor,
    AuditAction.SERVICE_COVERAGE_CHANGED,
    "ServiceRecord",
    serviceRecordId,
    {
      vehicleId,
      change: "added",
      coverageIds: ids,
      kinds: [...new Set(inputs.map((input) => input.kind))],
    },
  );
  return ids;
}

async function recordVehicle(recordId: string): Promise<string> {
  const record = await getPrismaClient().serviceRecord.findUnique({
    where: { id: recordId },
    select: { vehicleId: true },
  });
  if (!record) throw new WarrantyError("NOT_FOUND");
  return record.vehicleId;
}

/** Member with access: mark parts of an existing service as free / covered. */
export async function addServiceCoverages(
  actor: WarrantyMutationContext,
  serviceRecordId: string,
  inputs: readonly CoverageInput[],
) {
  const vehicleId = await recordVehicle(serviceRecordId);
  return transaction(async (tx) => {
    await lockWarrantyActor(tx, actor, vehicleId, {
      adminOnly: false,
      requireActiveVehicle: true,
    });
    await lockServiceRecordRow(tx, serviceRecordId);
    const ids = await addCoveragesLocked(
      tx,
      actor,
      vehicleId,
      serviceRecordId,
      inputs,
    );
    return { coverageIds: ids };
  });
}

/** Super admin: void a coverage once (gives a package use back). */
export async function voidServiceCoverage(
  actor: WarrantyMutationContext,
  coverageId: string,
  reason: string,
  now: Date = new Date(),
) {
  const found = await getPrismaClient().serviceCoverage.findUnique({
    where: { id: coverageId },
    select: { serviceRecord: { select: { vehicleId: true } } },
  });
  if (!found) throw new WarrantyError("NOT_FOUND");
  const vehicleId = found.serviceRecord.vehicleId;

  return transaction(async (tx) => {
    await lockWarrantyActor(tx, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: false,
    });
    const [row] = await lockRows(tx, "ServiceCoverage", [coverageId]);
    if (!row) throw new WarrantyError("NOT_FOUND");
    const coverage = await tx.serviceCoverage.findUniqueOrThrow({
      where: { id: coverageId },
      select: { voidedAt: true, serviceRecordId: true, kind: true },
    });
    if (coverage.voidedAt) throw new WarrantyError("ALREADY_VOIDED");

    await tx.serviceCoverage.update({
      where: { id: coverageId },
      data: { voidedAt: now, voidedByUserId: actor.userId, voidReason: reason },
    });
    await audit(
      tx,
      actor,
      AuditAction.SERVICE_COVERAGE_CHANGED,
      "ServiceCoverage",
      coverageId,
      {
        vehicleId,
        serviceRecordId: coverage.serviceRecordId,
        change: "voided",
        kind: coverage.kind,
      },
    );
    return { coverageId };
  });
}
