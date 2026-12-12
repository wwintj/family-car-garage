import "server-only";

import { createHash } from "node:crypto";

import { AuditAction, Prisma } from "@/generated/prisma/client";
import { businessDateToDateColumn, businessToday } from "@/lib/business-date";
import {
  QUANTITY_SCALE,
  addDecimal,
  allocateFifo,
  compareDecimal,
  fromUnits,
  landedUnitCosts,
  subtractDecimal,
  toUnits,
} from "@/lib/inventory-math";
import {
  ADMIN_OPERATION_KINDS,
  REVERSIBLE_OPERATION_KINDS,
  type OperationKindName,
} from "@/lib/inventory-types";
import { appendAuditLog } from "@/server/auth/audit";
import { getPrismaClient } from "@/server/db/prisma";

import {
  INVENTORY_TRANSACTION_OPTIONS,
  lockInventoryActor,
  lockPartBatches,
  lockPartRow,
  type InventoryMutationContext,
  type LockedBatch,
} from "./inventory-actor";
import { InventoryError } from "./inventory-errors";
import type {
  CreatePurchaseInput,
  CreateShoppingItemInput,
  InstallationInput,
  OperationInput,
  PartFields,
} from "./inventory-validation";

type Tx = Prisma.TransactionClient;

const ZERO = BigInt(0);

const PART_FIELD_NAMES = [
  "name",
  "category",
  "brand",
  "oemNumber",
  "manufacturerNumber",
  "specification",
  "stockUnit",
  "quality",
  "lowStockThreshold",
  "notes",
] as const satisfies readonly (keyof PartFields)[];

function transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
  return getPrismaClient().$transaction(run, INVENTORY_TRANSACTION_OPTIONS);
}

function date(value: string): Date {
  return businessDateToDateColumn(value);
}

/** Stable JSON (sorted keys) of a request, so a replay can be compared. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([key, entry]) => key !== "idempotencyKey" && entry !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    return `{${entries
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function requestHash(scope: string, input: unknown): string {
  return createHash("sha256")
    .update(`${scope}\n${canonical(input)}`)
    .digest("hex");
}

/** A deterministic UUID-shaped key for operations derived from another one. */
export function derivedKey(...parts: string[]): string {
  const hex = createHash("sha256").update(parts.join("\n")).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

type Replayable = { requestHash: string; id: string } | null;

function replayOrConflict(existing: Replayable, hash: string) {
  if (!existing) return null;
  if (existing.requestHash !== hash) {
    throw new InventoryError("IDEMPOTENCY_CONFLICT");
  }
  return existing.id;
}

/**
 * Runs a write once per idempotency key: a repeated key with the same
 * content returns the first result; different content is refused. Two
 * concurrent first submissions race on the unique key and the loser
 * replays the winner.
 */
async function once(
  lookup: () => Promise<Replayable>,
  hash: string,
  run: () => Promise<string>,
): Promise<{ id: string; replayed: boolean }> {
  const before = replayOrConflict(await lookup(), hash);
  if (before) return { id: before, replayed: true };

  try {
    return { id: await run(), replayed: false };
  } catch (error) {
    if (isUniqueViolation(error)) {
      const after = replayOrConflict(await lookup(), hash);
      if (after) return { id: after, replayed: true };
    }
    throw error;
  }
}

const findOperationByKey = (key: string) => () =>
  getPrismaClient().inventoryOperation.findUnique({
    where: { idempotencyKey: key },
    select: { id: true, requestHash: true },
  });

/** Inside the transaction (READ COMMITTED), after the part lock. */
async function assertKeyUnused(tx: Tx, key: string) {
  const existing = await tx.inventoryOperation.findUnique({
    where: { idempotencyKey: key },
    select: { id: true },
  });
  // Let the caller's unique-key path replay it after rollback.
  if (existing) {
    throw new Prisma.PrismaClientKnownRequestError("duplicate key", {
      code: "P2002",
      clientVersion: Prisma.prismaVersion.client,
    });
  }
}

type MovementPlan = {
  batchId: string;
  delta: string;
  unitCost: string | null;
};

/** Applies movements to locked batches; refuses anything below zero. */
async function applyMovements(
  tx: Tx,
  batches: LockedBatch[],
  operationId: string,
  plans: MovementPlan[],
) {
  const byId = new Map(batches.map((batch) => [batch.id, batch]));

  for (const plan of plans) {
    const batch = byId.get(plan.batchId);
    if (!batch) throw new InventoryError("BATCH_NOT_USABLE");

    const next = addDecimal(batch.onHand, plan.delta, QUANTITY_SCALE);
    if (compareDecimal(next, "0", QUANTITY_SCALE) < 0) {
      throw new InventoryError("INSUFFICIENT_STOCK");
    }

    batch.onHand = next;
    await tx.inventoryBatch.update({
      where: { id: batch.id },
      data: { onHand: next },
    });
  }

  if (plans.length > 0) {
    await tx.inventoryMovement.createMany({
      data: plans.map((plan) => ({
        operationId,
        batchId: plan.batchId,
        quantityDelta: plan.delta,
        unitCost: plan.unitCost,
      })),
    });
  }
}

function negate(value: string): string {
  return fromUnits(-toUnits(value, QUANTITY_SCALE), QUANTITY_SCALE);
}

function audit(
  tx: Tx,
  actor: InventoryMutationContext,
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

// ---------------------------------------------------------------- parts

export async function createPart(
  actor: InventoryMutationContext,
  input: { fields: PartFields },
) {
  return transaction(async (tx) => {
    await lockInventoryActor(tx, actor, {
      adminOnly: false,
      vehicleId: null,
      requireActiveVehicle: false,
    });

    const part = await tx.part.create({
      data: { ...input.fields, createdByUserId: actor.userId },
      select: { id: true },
    });

    await audit(tx, actor, AuditAction.PART_CHANGED, "Part", part.id, {
      created: true,
      category: input.fields.category,
    });

    return { partId: part.id };
  });
}

function sameDecimal(left: unknown, right: string | null): boolean {
  if (left === null || left === undefined) return right === null;
  if (right === null) return false;
  return compareDecimal(String(left), right, QUANTITY_SCALE) === 0;
}

export async function updatePart(
  actor: InventoryMutationContext,
  partId: string,
  input: { fields: PartFields; isArchived: boolean },
) {
  return transaction(async (tx) => {
    await lockInventoryActor(tx, actor, {
      adminOnly: false,
      vehicleId: null,
      requireActiveVehicle: false,
    });
    await lockPartRow(tx, partId);

    const current = await tx.part.findUniqueOrThrow({ where: { id: partId } });
    const changed = PART_FIELD_NAMES.filter((name) =>
      name === "lowStockThreshold"
        ? !sameDecimal(
            current.lowStockThreshold,
            input.fields.lowStockThreshold,
          )
        : current[name] !== input.fields[name],
    );
    const archiveChanged = current.isArchived !== input.isArchived;

    if (changed.length === 0 && !archiveChanged) {
      throw new InventoryError("NO_CHANGES");
    }

    await tx.part.update({
      where: { id: partId },
      data: { ...input.fields, isArchived: input.isArchived },
    });

    await audit(tx, actor, AuditAction.PART_CHANGED, "Part", partId, {
      changedFields: archiveChanged ? [...changed, "isArchived"] : changed,
    });

    return { partId };
  });
}

export async function setPartFit(
  actor: InventoryMutationContext,
  partId: string,
  input: {
    vehicleId: string;
    status: "CONFIRMED" | "UNCONFIRMED" | "INCOMPATIBLE";
    evidence: string | null;
  },
) {
  return transaction(async (tx) => {
    await lockInventoryActor(tx, actor, {
      adminOnly: false,
      vehicleId: input.vehicleId,
      requireActiveVehicle: true,
    });
    await lockPartRow(tx, partId);

    const latest = await tx.partCompatibility.findFirst({
      where: { partId, vehicleId: input.vehicleId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { status: true, evidence: true },
    });

    if (
      latest &&
      latest.status === input.status &&
      latest.evidence === input.evidence
    ) {
      throw new InventoryError("NO_CHANGES");
    }

    const fit = await tx.partCompatibility.create({
      data: {
        partId,
        vehicleId: input.vehicleId,
        status: input.status,
        evidence: input.evidence,
        createdByUserId: actor.userId,
      },
      select: { id: true },
    });

    await audit(
      tx,
      actor,
      AuditAction.PART_COMPATIBILITY_SET,
      "PartCompatibility",
      fit.id,
      { partId, vehicleId: input.vehicleId, status: input.status },
    );

    return { fitId: fit.id };
  });
}

export async function updateBatchLocation(
  actor: InventoryMutationContext,
  partId: string,
  batchId: string,
  location: string | null,
) {
  return transaction(async (tx) => {
    await lockInventoryActor(tx, actor, {
      adminOnly: false,
      vehicleId: null,
      requireActiveVehicle: false,
    });
    await lockPartRow(tx, partId);
    const batches = await lockPartBatches(tx, partId);
    if (!batches.some((batch) => batch.id === batchId)) {
      throw new InventoryError("BATCH_NOT_USABLE");
    }

    const current = await tx.inventoryBatch.findUniqueOrThrow({
      where: { id: batchId },
      select: { location: true },
    });
    if (current.location === location) throw new InventoryError("NO_CHANGES");

    await tx.inventoryBatch.update({
      where: { id: batchId },
      data: { location },
    });
    await audit(
      tx,
      actor,
      AuditAction.PART_CHANGED,
      "InventoryBatch",
      batchId,
      {
        partId,
        changedFields: ["location"],
      },
    );

    return { batchId };
  });
}

// ------------------------------------------------------------ purchases

export async function createPurchase(
  actor: InventoryMutationContext,
  input: CreatePurchaseInput,
) {
  const hash = requestHash("purchase", input);

  const result = await once(
    () =>
      getPrismaClient().partPurchase.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        select: { id: true, requestHash: true },
      }),
    hash,
    () =>
      transaction(async (tx) => {
        await lockInventoryActor(tx, actor, {
          adminOnly: false,
          vehicleId: input.vehicleId,
          requireActiveVehicle: true,
        });

        if (input.voucherAttachmentId) {
          const voucher = await tx.attachment.findFirst({
            where: {
              id: input.voucherAttachmentId,
              vehicleId: input.vehicleId ?? undefined,
              status: "ACTIVE",
            },
            select: { id: true },
          });
          if (!voucher) throw new InventoryError("ATTACHMENT_NOT_USABLE");
        }

        const partIds = [...new Set(input.lines.map((line) => line.partId))];
        for (const partId of [...partIds].sort()) {
          const part = await lockPartRow(tx, partId);
          if (part.isArchived) {
            throw new InventoryError("PART_ARCHIVED");
          }
        }

        const costs = landedUnitCosts(input.lines, input.shippingFee);

        const purchase = await tx.partPurchase.create({
          data: {
            idempotencyKey: input.idempotencyKey,
            requestHash: hash,
            channel: input.channel,
            channelName: input.channelName,
            orderNumber: input.orderNumber,
            productUrl: input.productUrl,
            shareCode: input.shareCode,
            sellerName: input.sellerName,
            purchasedOn: date(input.purchasedOn),
            paidOn: input.paidOn ? date(input.paidOn) : null,
            shippingFee: input.shippingFee,
            condition: input.condition,
            warrantyNote: input.warrantyNote,
            notes: input.notes,
            vehicleId: input.vehicleId,
            voucherAttachmentId: input.voucherAttachmentId,
            createdByUserId: actor.userId,
          },
          select: { id: true },
        });

        for (const [index, line] of input.lines.entries()) {
          const lineNumber = index + 1;
          const unitCost = costs[index]!.unitCost;
          const created = await tx.partPurchaseLine.create({
            data: {
              purchaseId: purchase.id,
              lineNumber,
              partId: line.partId,
              purchaseQuantity: line.purchaseQuantity,
              purchaseUnit: line.purchaseUnit,
              unitsPerPurchaseUnit: line.unitsPerPurchaseUnit,
              stockQuantity: line.stockQuantity,
              lineTotal: line.lineTotal,
              unitCost,
            },
            select: { id: true },
          });
          const batch = await tx.inventoryBatch.create({
            data: {
              partId: line.partId,
              purchaseLineId: created.id,
              receivedOn: date(input.purchasedOn),
              quantityReceived: line.stockQuantity,
              onHand: line.stockQuantity,
              unitCost,
              condition: input.condition,
              location: input.location,
            },
            select: { id: true },
          });
          const operation = await tx.inventoryOperation.create({
            data: {
              idempotencyKey: derivedKey(
                input.idempotencyKey,
                "line",
                String(lineNumber),
              ),
              requestHash: hash,
              kind: "RECEIVE",
              partId: line.partId,
              purchaseId: purchase.id,
              occurredOn: date(input.purchasedOn),
              createdByUserId: actor.userId,
            },
            select: { id: true },
          });
          await tx.inventoryMovement.create({
            data: {
              operationId: operation.id,
              batchId: batch.id,
              quantityDelta: line.stockQuantity,
              unitCost,
            },
          });
        }

        await audit(
          tx,
          actor,
          AuditAction.PART_PURCHASE_CREATED,
          "PartPurchase",
          purchase.id,
          { lineCount: input.lines.length, partIds, channel: input.channel },
        );

        return purchase.id;
      }),
  );

  return { purchaseId: result.id, replayed: result.replayed };
}

export async function voidPurchase(
  actor: InventoryMutationContext,
  purchaseId: string,
  reason: string,
  now: Date = new Date(),
) {
  const found = await getPrismaClient().partPurchase.findUnique({
    where: { id: purchaseId },
    select: { lines: { select: { partId: true } } },
  });
  if (!found) throw new InventoryError("NOT_FOUND");

  return transaction(async (tx) => {
    await lockInventoryActor(tx, actor, {
      adminOnly: true,
      vehicleId: null,
      requireActiveVehicle: false,
    });

    const partIds = [...new Set(found.lines.map((line) => line.partId))].sort();
    const locked = new Map<string, LockedBatch[]>();
    for (const partId of partIds) {
      await lockPartRow(tx, partId);
      locked.set(partId, await lockPartBatches(tx, partId));
    }

    const purchase = await tx.partPurchase.findUniqueOrThrow({
      where: { id: purchaseId },
      select: {
        status: true,
        idempotencyKey: true,
        lines: {
          orderBy: { lineNumber: "asc" },
          select: {
            id: true,
            lineNumber: true,
            partId: true,
            batch: { select: { id: true } },
          },
        },
      },
    });
    if (purchase.status === "VOIDED")
      throw new InventoryError("ALREADY_VOIDED");

    for (const line of purchase.lines) {
      const batch = locked
        .get(line.partId)!
        .find((candidate) => candidate.id === line.batch?.id);
      if (
        !batch ||
        compareDecimal(batch.onHand, batch.quantityReceived, QUANTITY_SCALE) !==
          0
      ) {
        throw new InventoryError("PURCHASE_IN_USE");
      }
    }

    for (const line of purchase.lines) {
      const batches = locked.get(line.partId)!;
      const batch = batches.find(
        (candidate) => candidate.id === line.batch!.id,
      )!;
      const operation = await tx.inventoryOperation.create({
        data: {
          idempotencyKey: derivedKey(
            purchase.idempotencyKey,
            "void",
            String(line.lineNumber),
          ),
          requestHash: requestHash("void-purchase", { purchaseId, reason }),
          kind: "VOID_PURCHASE",
          partId: line.partId,
          purchaseId,
          occurredOn: date(businessToday(now)),
          reason,
          createdByUserId: actor.userId,
        },
        select: { id: true },
      });
      await applyMovements(tx, batches, operation.id, [
        {
          batchId: batch.id,
          delta: negate(batch.onHand),
          unitCost: batch.unitCost,
        },
      ]);
    }

    await tx.partPurchase.update({
      where: { id: purchaseId },
      data: {
        status: "VOIDED",
        voidedAt: now,
        voidedByUserId: actor.userId,
        voidReason: reason,
      },
    });

    await audit(
      tx,
      actor,
      AuditAction.PART_PURCHASE_VOIDED,
      "PartPurchase",
      purchaseId,
      {
        lineCount: purchase.lines.length,
      },
    );

    return { purchaseId };
  });
}

// ----------------------------------------------------------- operations

/** Net quantity that may still come back from an issue, per batch. */
/** Stock leaving a part: the chosen batch, or FIFO over all batches. */
function planOutflow(
  batches: LockedBatch[],
  quantity: string,
  batchId: string | null,
): MovementPlan[] {
  let allocations;
  if (batchId) {
    const batch = batches.find((candidate) => candidate.id === batchId);
    if (!batch) throw new InventoryError("BATCH_NOT_USABLE");
    if (compareDecimal(batch.onHand, quantity, QUANTITY_SCALE) < 0) {
      throw new InventoryError("INSUFFICIENT_STOCK");
    }
    allocations = [{ batchId: batch.id, quantity }];
  } else {
    allocations = allocateFifo(batches, quantity);
    if (!allocations) throw new InventoryError("INSUFFICIENT_STOCK");
  }
  return allocations.map((allocation) => ({
    batchId: allocation.batchId,
    delta: negate(allocation.quantity),
    unitCost:
      batches.find((batch) => batch.id === allocation.batchId)?.unitCost ??
      null,
  }));
}

export type LockedIssueInput = {
  idempotencyKey: string;
  requestHash: string;
  partId: string;
  vehicleId: string;
  quantity: string;
  batchId: string | null;
  occurredOn: string;
  odometerKm: string | null;
  notes: string | null;
};

/**
 * Issues stock to a vehicle inside the caller's transaction. The caller has
 * already locked actor, vehicle, the part row and its batches (in that
 * order) and checked the part is not archived. Used by work orders (M8).
 */
export async function issueLocked(
  tx: Tx,
  actor: InventoryMutationContext,
  batches: LockedBatch[],
  input: LockedIssueInput,
): Promise<{ operationId: string; movements: MovementPlan[] }> {
  await assertKeyUnused(tx, input.idempotencyKey);
  const plans = planOutflow(batches, input.quantity, input.batchId);
  const operation = await tx.inventoryOperation.create({
    data: {
      idempotencyKey: input.idempotencyKey,
      requestHash: input.requestHash,
      kind: "ISSUE",
      partId: input.partId,
      vehicleId: input.vehicleId,
      odometerKm: input.odometerKm,
      occurredOn: date(input.occurredOn),
      notes: input.notes,
      createdByUserId: actor.userId,
    },
    select: { id: true },
  });
  await applyMovements(tx, batches, operation.id, plans);
  await audit(
    tx,
    actor,
    AuditAction.INVENTORY_OPERATION_RECORDED,
    "InventoryOperation",
    operation.id,
    { kind: "ISSUE", partId: input.partId, movementCount: plans.length },
  );
  return { operationId: operation.id, movements: plans };
}

async function returnableByBatch(tx: Tx, sourceOperationId: string) {
  const source = await tx.inventoryOperation.findUniqueOrThrow({
    where: { id: sourceOperationId },
    select: {
      movements: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { batchId: true, quantityDelta: true, unitCost: true },
      },
    },
  });
  const returns = await tx.inventoryOperation.findMany({
    where: { sourceOperationId, kind: "RETURN_FROM_USE" },
    select: {
      movements: { select: { batchId: true, quantityDelta: true } },
      reversedBy: {
        select: {
          movements: { select: { batchId: true, quantityDelta: true } },
        },
      },
    },
  });

  const returnable = new Map<
    string,
    { quantity: bigint; unitCost: string | null }
  >();
  for (const movement of source.movements) {
    const previous = returnable.get(movement.batchId);
    returnable.set(movement.batchId, {
      quantity:
        (previous?.quantity ?? ZERO) -
        toUnits(String(movement.quantityDelta), QUANTITY_SCALE),
      unitCost: movement.unitCost === null ? null : String(movement.unitCost),
    });
  }

  for (const ret of returns) {
    const movements = [...ret.movements, ...(ret.reversedBy?.movements ?? [])];
    for (const movement of movements) {
      const entry = returnable.get(movement.batchId);
      if (entry) {
        entry.quantity -= toUnits(
          String(movement.quantityDelta),
          QUANTITY_SCALE,
        );
      }
    }
  }

  return returnable;
}

export async function recordOperation(
  actor: InventoryMutationContext,
  partId: string,
  input: OperationInput,
) {
  const hash = requestHash(`operation:${partId}`, input);

  // The source issue's vehicle decides the ACL of a return; read it before
  // locking so the lock order (vehicle before part) is kept.
  let sourceVehicleId: string | null = null;
  if (input.kind === "RETURN_FROM_USE") {
    const source = await getPrismaClient().inventoryOperation.findUnique({
      where: { id: input.sourceOperationId },
      select: { vehicleId: true },
    });
    if (!source) throw new InventoryError("SOURCE_NOT_USABLE");
    sourceVehicleId = source.vehicleId;
  }

  const adminOnly = (ADMIN_OPERATION_KINDS as readonly string[]).includes(
    input.kind,
  );
  const vehicleId = input.kind === "ISSUE" ? input.vehicleId : sourceVehicleId;

  const result = await once(
    findOperationByKey(input.idempotencyKey),
    hash,
    () =>
      transaction(async (tx) => {
        await lockInventoryActor(tx, actor, {
          adminOnly,
          vehicleId,
          requireActiveVehicle: input.kind === "ISSUE",
        });
        const part = await lockPartRow(tx, partId);
        if (
          part.isArchived &&
          (input.kind === "ISSUE" || input.kind === "OPENING")
        ) {
          throw new InventoryError("PART_ARCHIVED");
        }
        await assertKeyUnused(tx, input.idempotencyKey);
        const batches = await lockPartBatches(tx, partId);
        const batchById = (id: string) => {
          const batch = batches.find((candidate) => candidate.id === id);
          if (!batch) throw new InventoryError("BATCH_NOT_USABLE");
          return batch;
        };

        const base = {
          idempotencyKey: input.idempotencyKey,
          requestHash: hash,
          kind: input.kind,
          partId,
          occurredOn: date(input.occurredOn),
          notes: input.notes,
          createdByUserId: actor.userId,
        };
        let plans: MovementPlan[] = [];
        let extra: Partial<Prisma.InventoryOperationUncheckedCreateInput> = {};

        switch (input.kind) {
          case "ISSUE":
          case "SCRAP": {
            plans = planOutflow(batches, input.quantity, input.batchId);
            extra =
              input.kind === "ISSUE"
                ? { vehicleId: input.vehicleId, odometerKm: input.odometerKm }
                : { reason: input.reason };
            break;
          }
          case "RETURN_FROM_USE": {
            const source = await tx.inventoryOperation.findUnique({
              where: { id: input.sourceOperationId },
              select: {
                kind: true,
                partId: true,
                reversedBy: { select: { id: true } },
              },
            });
            if (
              !source ||
              source.kind !== "ISSUE" ||
              source.partId !== partId ||
              source.reversedBy
            ) {
              throw new InventoryError("SOURCE_NOT_USABLE");
            }

            const returnable = await returnableByBatch(
              tx,
              input.sourceOperationId,
            );
            let remaining = toUnits(input.quantity, QUANTITY_SCALE);
            // Return to the most recently used batch of that issue first.
            for (const [batchId, entry] of [
              ...returnable.entries(),
            ].reverse()) {
              if (remaining === ZERO) break;
              if (entry.quantity <= ZERO) continue;
              const take =
                entry.quantity < remaining ? entry.quantity : remaining;
              plans.push({
                batchId,
                delta: fromUnits(take, QUANTITY_SCALE),
                unitCost: entry.unitCost,
              });
              remaining -= take;
            }
            if (remaining > ZERO)
              throw new InventoryError("RETURN_EXCEEDS_ISSUE");
            extra = {
              sourceOperationId: input.sourceOperationId,
              vehicleId: sourceVehicleId,
            };
            break;
          }
          case "RETURN_TO_SELLER": {
            const batch = batchById(input.batchId);
            if (!batch.purchaseLineId)
              throw new InventoryError("BATCH_NOT_USABLE");
            const line = await tx.partPurchaseLine.findUniqueOrThrow({
              where: { id: batch.purchaseLineId },
              select: {
                purchaseId: true,
                purchase: { select: { status: true } },
              },
            });
            if (line.purchase.status !== "ACTIVE") {
              throw new InventoryError("BATCH_NOT_USABLE");
            }
            if (
              compareDecimal(batch.onHand, input.quantity, QUANTITY_SCALE) < 0
            ) {
              throw new InventoryError("INSUFFICIENT_STOCK");
            }
            plans = [
              {
                batchId: batch.id,
                delta: negate(input.quantity),
                unitCost: batch.unitCost,
              },
            ];
            extra = {
              purchaseId: line.purchaseId,
              refundAmount: input.refundAmount,
              reason: input.reason,
            };
            break;
          }
          case "OPEN_PACKAGE": {
            const batch = batchById(input.batchId);
            if (batch.openedOn !== null)
              throw new InventoryError("ALREADY_OPENED");
            await tx.inventoryBatch.update({
              where: { id: batch.id },
              data: { openedOn: date(input.occurredOn) },
            });
            break;
          }
          case "COUNT_ADJUST": {
            const batch = batchById(input.batchId);
            const delta = subtractDecimal(
              input.countedQuantity,
              batch.onHand,
              QUANTITY_SCALE,
            );
            if (compareDecimal(delta, "0", QUANTITY_SCALE) === 0) {
              throw new InventoryError("NO_CHANGES");
            }
            plans = [{ batchId: batch.id, delta, unitCost: batch.unitCost }];
            extra = { reason: input.reason };
            break;
          }
          case "OPENING": {
            const batch = await tx.inventoryBatch.create({
              data: {
                partId,
                receivedOn: date(input.occurredOn),
                quantityReceived: input.quantity,
                onHand: "0",
                unitCost: input.unitCost,
                condition: input.condition,
                location: input.location,
              },
              select: { id: true },
            });
            batches.push({
              id: batch.id,
              onHand: "0.000",
              quantityReceived: input.quantity,
              unitCost: input.unitCost,
              purchaseLineId: null,
              openedOn: null,
            });
            plans = [
              {
                batchId: batch.id,
                delta: input.quantity,
                unitCost: input.unitCost,
              },
            ];
            extra = { reason: input.reason };
            break;
          }
        }

        const operation = await tx.inventoryOperation.create({
          data: { ...base, ...extra },
          select: { id: true },
        });
        await applyMovements(tx, batches, operation.id, plans);

        await audit(
          tx,
          actor,
          AuditAction.INVENTORY_OPERATION_RECORDED,
          "InventoryOperation",
          operation.id,
          { kind: input.kind, partId, movementCount: plans.length },
        );

        return operation.id;
      }),
  );

  return { operationId: result.id, replayed: result.replayed };
}

/**
 * Reverses an operation with compensating movements inside the caller's
 * transaction; the caller holds the part and batch locks. An issue with
 * live returns or installations is refused (HAS_DEPENDENTS).
 */
export async function reverseLocked(
  tx: Tx,
  actor: InventoryMutationContext,
  batches: LockedBatch[],
  operationId: string,
  input: {
    idempotencyKey: string;
    requestHash: string;
    reason: string;
    now: Date;
  },
): Promise<string> {
  await assertKeyUnused(tx, input.idempotencyKey);
  const operation = await tx.inventoryOperation.findUniqueOrThrow({
    where: { id: operationId },
    select: {
      kind: true,
      partId: true,
      vehicleId: true,
      reversedBy: { select: { id: true } },
      movements: {
        select: { batchId: true, quantityDelta: true, unitCost: true },
      },
      derived: {
        where: { kind: "RETURN_FROM_USE" },
        select: { reversedBy: { select: { id: true } } },
      },
      installations: { where: { voidedAt: null }, select: { id: true } },
    },
  });

  if (
    !REVERSIBLE_OPERATION_KINDS.includes(operation.kind as OperationKindName)
  ) {
    throw new InventoryError("NOT_REVERSIBLE");
  }
  if (operation.reversedBy) throw new InventoryError("ALREADY_REVERSED");
  if (
    operation.kind === "ISSUE" &&
    (operation.derived.some((ret) => !ret.reversedBy) ||
      operation.installations.length > 0)
  ) {
    throw new InventoryError("HAS_DEPENDENTS");
  }

  const reversal = await tx.inventoryOperation.create({
    data: {
      idempotencyKey: input.idempotencyKey,
      requestHash: input.requestHash,
      kind: "REVERSAL",
      partId: operation.partId,
      vehicleId: operation.vehicleId,
      reversesOperationId: operationId,
      occurredOn: date(businessToday(input.now)),
      reason: input.reason,
      createdByUserId: actor.userId,
    },
    select: { id: true },
  });

  await applyMovements(
    tx,
    batches,
    reversal.id,
    operation.movements.map((movement) => ({
      batchId: movement.batchId,
      delta: negate(String(movement.quantityDelta)),
      unitCost: movement.unitCost === null ? null : String(movement.unitCost),
    })),
  );

  await audit(
    tx,
    actor,
    AuditAction.INVENTORY_OPERATION_REVERSED,
    "InventoryOperation",
    reversal.id,
    { reversesOperationId: operationId, kind: operation.kind },
  );

  return reversal.id;
}

export async function reverseOperation(
  actor: InventoryMutationContext,
  operationId: string,
  input: { idempotencyKey: string; reason: string },
  now: Date = new Date(),
) {
  const original = await getPrismaClient().inventoryOperation.findUnique({
    where: { id: operationId },
    select: { partId: true },
  });
  if (!original) throw new InventoryError("NOT_FOUND");

  const hash = requestHash(`reverse:${operationId}`, input);

  const result = await once(
    findOperationByKey(input.idempotencyKey),
    hash,
    () =>
      transaction(async (tx) => {
        await lockInventoryActor(tx, actor, {
          adminOnly: true,
          vehicleId: null,
          requireActiveVehicle: false,
        });
        await lockPartRow(tx, original.partId);
        const batches = await lockPartBatches(tx, original.partId);
        return reverseLocked(tx, actor, batches, operationId, {
          idempotencyKey: input.idempotencyKey,
          requestHash: hash,
          reason: input.reason,
          now,
        });
      }),
  );

  return { operationId: result.id, replayed: result.replayed };
}

// -------------------------------------------------------- installations

export async function recordInstallation(
  actor: InventoryMutationContext,
  partId: string,
  input: InstallationInput,
) {
  return transaction(async (tx) => {
    await lockInventoryActor(tx, actor, {
      adminOnly: false,
      vehicleId: input.vehicleId,
      requireActiveVehicle: true,
    });
    await lockPartRow(tx, partId);

    if (input.operationId) {
      const operation = await tx.inventoryOperation.findUnique({
        where: { id: input.operationId },
        select: {
          kind: true,
          partId: true,
          vehicleId: true,
          reversedBy: { select: { id: true } },
        },
      });
      if (
        !operation ||
        operation.kind !== "ISSUE" ||
        operation.partId !== partId ||
        operation.vehicleId !== input.vehicleId ||
        operation.reversedBy
      ) {
        throw new InventoryError("SOURCE_NOT_USABLE");
      }
    }

    const installation = await tx.partInstallation.create({
      data: {
        vehicleId: input.vehicleId,
        partId,
        action: input.action,
        performedOn: date(input.performedOn),
        odometerKm: input.odometerKm,
        position: input.position,
        operationId: input.operationId,
        notes: input.notes,
        createdByUserId: actor.userId,
      },
      select: { id: true },
    });

    await audit(
      tx,
      actor,
      AuditAction.PART_INSTALLATION_CHANGED,
      "PartInstallation",
      installation.id,
      { partId, vehicleId: input.vehicleId, action: input.action },
    );

    return { installationId: installation.id };
  });
}

export async function voidInstallation(
  actor: InventoryMutationContext,
  installationId: string,
  reason: string,
  now: Date = new Date(),
) {
  return transaction(async (tx) => {
    await lockInventoryActor(tx, actor, {
      adminOnly: true,
      vehicleId: null,
      requireActiveVehicle: false,
    });

    const installation = await tx.partInstallation.findUnique({
      where: { id: installationId },
      select: { voidedAt: true },
    });
    if (!installation) throw new InventoryError("NOT_FOUND");
    if (installation.voidedAt) throw new InventoryError("ALREADY_VOIDED");

    await tx.partInstallation.update({
      where: { id: installationId },
      data: { voidedAt: now, voidedByUserId: actor.userId, voidReason: reason },
    });

    await audit(
      tx,
      actor,
      AuditAction.PART_INSTALLATION_CHANGED,
      "PartInstallation",
      installationId,
      { voided: true },
    );

    return { installationId };
  });
}

// -------------------------------------------------------- shopping list

export async function createShoppingItem(
  actor: InventoryMutationContext,
  input: CreateShoppingItemInput,
) {
  return transaction(async (tx) => {
    await lockInventoryActor(tx, actor, {
      adminOnly: false,
      vehicleId: null,
      requireActiveVehicle: false,
    });

    let name = input.name;
    if (input.partId) {
      const part = await tx.part.findUnique({
        where: { id: input.partId },
        select: { name: true },
      });
      if (!part) throw new InventoryError("NOT_FOUND");
      name = name ?? part.name;
    }

    const item = await tx.partShoppingItem.create({
      data: {
        partId: input.partId,
        name: name!,
        quantity: input.quantity,
        notes: input.notes,
        createdByUserId: actor.userId,
      },
      select: { id: true },
    });

    await audit(
      tx,
      actor,
      AuditAction.PART_SHOPPING_LIST_CHANGED,
      "PartShoppingItem",
      item.id,
      { created: true, partId: input.partId },
    );

    return { itemId: item.id };
  });
}

export async function closeShoppingItem(
  actor: InventoryMutationContext,
  itemId: string,
  status: "PURCHASED" | "CANCELLED",
  now: Date = new Date(),
) {
  return transaction(async (tx) => {
    await lockInventoryActor(tx, actor, {
      adminOnly: false,
      vehicleId: null,
      requireActiveVehicle: false,
    });

    const item = await tx.partShoppingItem.findUnique({
      where: { id: itemId },
      select: { status: true },
    });
    if (!item) throw new InventoryError("NOT_FOUND");
    if (item.status !== "OPEN") throw new InventoryError("ALREADY_CLOSED");

    await tx.partShoppingItem.update({
      where: { id: itemId },
      data: { status, closedAt: now, closedByUserId: actor.userId },
    });

    await audit(
      tx,
      actor,
      AuditAction.PART_SHOPPING_LIST_CHANGED,
      "PartShoppingItem",
      itemId,
      { status },
    );

    return { itemId };
  });
}
