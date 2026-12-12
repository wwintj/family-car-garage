import "server-only";

import { AuditAction, Prisma } from "@/generated/prisma/client";
import {
  businessDateOf,
  businessDateToDateColumn,
  businessToday,
  dateColumnToBusinessDate,
} from "@/lib/business-date";
import {
  QUANTITY_SCALE,
  compareDecimal,
  subtractDecimal,
  sumQuantities,
} from "@/lib/inventory-math";
import {
  WORK_ORDER_MAX_PAYLOAD_BYTES,
  WORK_ORDER_UNTITLED,
  emptyWorkOrderPayload,
  type WorkOrderPayload,
} from "@/lib/work-order-types";
import { appendAuditLog } from "@/server/auth/audit";
import type { RequestContext } from "@/server/auth/request-context";
import { getPrismaClient } from "@/server/db/prisma";
import { lockServiceRecordRow } from "@/server/db/row-locks";
import {
  INVENTORY_TRANSACTION_OPTIONS,
  lockPartBatches,
  lockPartRow,
  type LockedBatch,
} from "@/server/inventory/inventory-actor";
import { InventoryError } from "@/server/inventory/inventory-errors";
import {
  derivedKey,
  issueLocked,
  requestHash,
  reverseLocked,
} from "@/server/inventory/inventory-management";
import {
  lockKnowledgeActor,
  type KnowledgeActorSnapshot,
} from "@/server/knowledge/knowledge-actor";
import { KnowledgeError } from "@/server/knowledge/knowledge-errors";
import { createEventLocked } from "@/server/maintenance/maintenance-management";
import { MaintenanceError } from "@/server/maintenance/maintenance-errors";
import { writeServiceItemLocked } from "@/server/service-items/service-item-management";
import { versionCreateData } from "@/server/service-records/service-record-management";
import { addCoveragesLocked } from "@/server/warranty/warranty-management";

import { WorkOrderError, type WorkOrderErrorCode } from "./work-order-errors";
import {
  toSubmission,
  workOrderPayloadSchema,
  type CorrectInfoInput,
  type CorrectStockLineInput,
} from "./work-order-validation";

export type WorkOrderMutationContext = KnowledgeActorSnapshot & RequestContext;

type Tx = Prisma.TransactionClient;

const SHARED_CODES = new Set<WorkOrderErrorCode>([
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "VEHICLE_NOT_FOUND",
  "VEHICLE_ARCHIVED",
]);

/**
 * Work orders run at READ COMMITTED like stock writes: after waiting for a
 * draft or part lock a transaction must see what the previous one committed.
 */
function transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
  return getPrismaClient().$transaction(run, INVENTORY_TRANSACTION_OPTIONS);
}

/** Session → user → vehicle → vehicle access, the project's lock order. */
async function lockActor(
  tx: Tx,
  actor: WorkOrderMutationContext,
  vehicleId: string,
  options: { adminOnly: boolean; requireActiveVehicle: boolean },
) {
  try {
    return await lockKnowledgeActor(tx, actor, vehicleId, options);
  } catch (error) {
    if (
      error instanceof KnowledgeError &&
      SHARED_CODES.has(error.code as WorkOrderErrorCode)
    ) {
      throw new WorkOrderError(error.code as WorkOrderErrorCode);
    }
    throw error;
  }
}

function audit(
  tx: Tx,
  actor: WorkOrderMutationContext,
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

function titleOf(payload: WorkOrderPayload): string {
  return payload.title.trim() || WORK_ORDER_UNTITLED;
}

function payloadJson(payload: WorkOrderPayload): Prisma.InputJsonValue {
  const json = JSON.stringify(payload);
  if (Buffer.byteLength(json, "utf8") > WORK_ORDER_MAX_PAYLOAD_BYTES) {
    throw new WorkOrderError("PAYLOAD_TOO_LARGE");
  }
  return JSON.parse(json) as Prisma.InputJsonValue;
}

type LockedDraft = {
  id: string;
  vehicleId: string;
  status: "DRAFT" | "SUBMITTED" | "DISCARDED";
  revision: number;
  createdByUserId: string;
  serviceRecordId: string | null;
};

async function lockDraftRow(tx: Tx, draftId: string): Promise<LockedDraft> {
  const rows = await tx.$queryRaw<
    Array<{
      id: string;
      vehicleId: string;
      status: LockedDraft["status"];
      revision: number | bigint;
      createdByUserId: string;
      serviceRecordId: string | null;
    }>
  >`
    SELECT \`id\`, \`vehicleId\`, \`status\`, \`revision\`, \`createdByUserId\`, \`serviceRecordId\`
    FROM \`WorkOrderDraft\`
    WHERE \`id\` = ${draftId}
    FOR UPDATE
  `;
  const row = rows[0];
  if (!row) throw new WorkOrderError("NOT_FOUND");
  return { ...row, revision: Number(row.revision) };
}

/** The draft's vehicle, read before locking so the lock order is kept. */
async function draftVehicleId(draftId: string): Promise<string> {
  const draft = await getPrismaClient().workOrderDraft.findUnique({
    where: { id: draftId },
    select: { vehicleId: true },
  });
  if (!draft) throw new WorkOrderError("NOT_FOUND");
  return draft.vehicleId;
}

function assertSameVehicle(draft: LockedDraft, vehicleId: string) {
  // The vehicle in the URL must match: a draft never moves between cars.
  if (draft.vehicleId !== vehicleId) throw new WorkOrderError("NOT_FOUND");
}

// ---------------------------------------------------------------- drafts

export async function createWorkOrderDraft(
  actor: WorkOrderMutationContext,
  vehicleId: string,
  payload: WorkOrderPayload = emptyWorkOrderPayload(),
) {
  const json = payloadJson(payload);

  return transaction(async (tx) => {
    await lockActor(tx, actor, vehicleId, {
      adminOnly: false,
      requireActiveVehicle: true,
    });

    const draft = await tx.workOrderDraft.create({
      data: {
        vehicleId,
        title: titleOf(payload),
        payload: json,
        createdByUserId: actor.userId,
        updatedByUserId: actor.userId,
      },
      select: { id: true, revision: true },
    });

    await audit(
      tx,
      actor,
      AuditAction.WORK_ORDER_DRAFT_CHANGED,
      "WorkOrderDraft",
      draft.id,
      { vehicleId, change: "created" },
    );

    return { draftId: draft.id, revision: draft.revision };
  });
}

export async function saveWorkOrderDraft(
  actor: WorkOrderMutationContext,
  vehicleId: string,
  draftId: string,
  input: { revision: number; payload: WorkOrderPayload },
  now: Date = new Date(),
) {
  const json = payloadJson(input.payload);

  return transaction(async (tx) => {
    await lockActor(tx, actor, vehicleId, {
      adminOnly: false,
      requireActiveVehicle: true,
    });
    const draft = await lockDraftRow(tx, draftId);
    assertSameVehicle(draft, vehicleId);
    if (draft.status !== "DRAFT") throw new WorkOrderError("DRAFT_CLOSED");
    if (draft.revision !== input.revision) {
      throw new WorkOrderError("REVISION_CONFLICT");
    }

    const revision = draft.revision + 1;
    await tx.workOrderDraft.update({
      where: { id: draftId },
      data: {
        title: titleOf(input.payload),
        payload: json,
        revision,
        updatedByUserId: actor.userId,
        updatedAt: now,
      },
    });

    await audit(
      tx,
      actor,
      AuditAction.WORK_ORDER_DRAFT_CHANGED,
      "WorkOrderDraft",
      draftId,
      { vehicleId, change: "saved", revision },
    );

    return { revision };
  });
}

/** The creator or a super admin may discard an open draft. */
export async function discardWorkOrderDraft(
  actor: WorkOrderMutationContext,
  vehicleId: string,
  draftId: string,
  input: { revision: number },
  now: Date = new Date(),
) {
  return transaction(async (tx) => {
    const { user } = await lockActor(tx, actor, vehicleId, {
      adminOnly: false,
      requireActiveVehicle: false,
    });
    const draft = await lockDraftRow(tx, draftId);
    assertSameVehicle(draft, vehicleId);
    if (draft.status !== "DRAFT") throw new WorkOrderError("DRAFT_CLOSED");
    if (user.role !== "SUPER_ADMIN" && draft.createdByUserId !== user.id) {
      throw new WorkOrderError("FORBIDDEN");
    }
    if (draft.revision !== input.revision) {
      throw new WorkOrderError("REVISION_CONFLICT");
    }

    await tx.workOrderDraft.update({
      where: { id: draftId },
      data: {
        status: "DISCARDED",
        revision: draft.revision + 1,
        discardedAt: now,
        discardedByUserId: actor.userId,
        updatedByUserId: actor.userId,
        updatedAt: now,
      },
    });

    await audit(
      tx,
      actor,
      AuditAction.WORK_ORDER_DRAFT_CHANGED,
      "WorkOrderDraft",
      draftId,
      { vehicleId, change: "discarded" },
    );

    return { draftId };
  });
}

// ------------------------------------------------------------ submission

function lineError(error: unknown, where: string): never {
  if (error instanceof InventoryError && error.detail === null) {
    throw new InventoryError(error.code, where);
  }
  if (error instanceof MaintenanceError && error.detail === null) {
    throw new MaintenanceError(error.code, where);
  }
  throw error;
}

/**
 * Turns a draft into the formal record in one transaction: service record,
 * work order info, items, stock issues (with installations), maintenance
 * completions and file links. Any failure rolls all of it back and leaves
 * the draft open. A second submit of the same draft returns the first
 * result.
 */
export async function submitWorkOrderDraft(
  actor: WorkOrderMutationContext,
  vehicleId: string,
  draftId: string,
  input: { revision: number },
  now: Date = new Date(),
): Promise<{ serviceRecordId: string; replayed: boolean }> {
  if ((await draftVehicleId(draftId)) !== vehicleId) {
    throw new WorkOrderError("NOT_FOUND");
  }

  return transaction(async (tx) => {
    await lockActor(tx, actor, vehicleId, {
      adminOnly: false,
      requireActiveVehicle: true,
    });
    const locked = await lockDraftRow(tx, draftId);
    assertSameVehicle(locked, vehicleId);

    if (locked.status === "SUBMITTED" && locked.serviceRecordId) {
      return { serviceRecordId: locked.serviceRecordId, replayed: true };
    }
    if (locked.status !== "DRAFT") throw new WorkOrderError("DRAFT_CLOSED");
    if (locked.revision !== input.revision) {
      throw new WorkOrderError("REVISION_CONFLICT");
    }

    const stored = await tx.workOrderDraft.findUniqueOrThrow({
      where: { id: draftId },
      select: { payload: true },
    });
    const payload = workOrderPayloadSchema.safeParse(stored.payload);
    if (!payload.success) {
      throw new WorkOrderError("INVALID", "草稿内容无法识别，请重新填写");
    }
    const checked = toSubmission(payload.data);
    if (!checked.ok) {
      throw new WorkOrderError(
        "INVALID",
        checked.issues.slice(0, 5).join("；"),
      );
    }
    const order = checked.value;

    // Parts in id order, then each part's batches: no lock cycles with
    // stock operations (which lock one part, then its batches).
    const partIds = [...new Set(order.stock.map((line) => line.partId))].sort();
    const batchesByPart = new Map<string, LockedBatch[]>();
    const partNames = new Map<string, string>();
    for (const partId of partIds) {
      let part;
      try {
        part = await lockPartRow(tx, partId);
      } catch (error) {
        lineError(error, "库存领用里的零件");
      }
      if (part.isArchived) throw new InventoryError("PART_ARCHIVED");
      batchesByPart.set(partId, await lockPartBatches(tx, partId));
    }
    if (partIds.length > 0) {
      const parts = await tx.part.findMany({
        where: { id: { in: partIds } },
        select: { id: true, name: true },
      });
      for (const part of parts) partNames.set(part.id, part.name);
    }

    if (order.attachmentIds.length > 0) {
      const files = await tx.attachment.findMany({
        where: { id: { in: order.attachmentIds } },
        select: { id: true, vehicleId: true, status: true },
      });
      if (
        files.length !== order.attachmentIds.length ||
        files.some(
          (file) => file.vehicleId !== vehicleId || file.status !== "ACTIVE",
        )
      ) {
        throw new WorkOrderError("ATTACHMENT_NOT_USABLE");
      }
    }

    // 1. The service record (existing model, version 1).
    const record = await tx.serviceRecord.create({
      data: { vehicleId, createdByUserId: actor.userId },
      select: { id: true },
    });
    await tx.serviceRecordVersion.create({
      data: {
        serviceRecordId: record.id,
        versionNumber: 1,
        ...versionCreateData(
          order.record,
          actor.userId,
          null,
          order.record.occurredAt,
        ),
      },
    });
    await audit(
      tx,
      actor,
      AuditAction.SERVICE_RECORD_CREATED,
      "SERVICE_RECORD",
      record.id,
      {
        vehicleId,
        recordType: order.record.type,
        versionNumber: 1,
        workOrderDraftId: draftId,
      },
    );

    // 2. Work order number and labour.
    await tx.workOrderVersion.create({
      data: {
        serviceRecordId: record.id,
        versionNumber: 1,
        orderNumber: order.info.orderNumber,
        laborHours: order.info.laborHours,
        laborCost: order.info.laborCost,
        createdByUserId: actor.userId,
      },
    });

    // 3. Items bought for this order.
    const itemIds: string[] = [];
    for (const item of order.items) {
      const written = await writeServiceItemLocked(tx, {
        actorUserId: actor.userId,
        ipAddress: actor.ipAddress,
        vehicleId,
        serviceRecordId: record.id,
        input: item,
      });
      itemIds.push(written.id);
    }

    // 4. Stock issued from household inventory.
    for (const [index, line] of order.stock.entries()) {
      const where = `库存领用第 ${index + 1} 行（${partNames.get(line.partId) ?? "零件"}）`;
      let issued;
      try {
        issued = await issueLocked(tx, actor, batchesByPart.get(line.partId)!, {
          idempotencyKey: derivedKey("work-order", draftId, String(index)),
          requestHash: requestHash(`work-order:${draftId}:${index}`, line),
          partId: line.partId,
          vehicleId,
          quantity: line.quantity,
          batchId: line.batchId,
          occurredOn: order.performedOn,
          odometerKm: order.record.odometerKm,
          notes: line.notes,
        });
      } catch (error) {
        lineError(error, where);
      }

      await tx.workOrderPart.create({
        data: {
          serviceRecordId: record.id,
          partId: line.partId,
          operationId: issued.operationId,
          createdByUserId: actor.userId,
        },
      });

      if (line.install) {
        const installation = await tx.partInstallation.create({
          data: {
            vehicleId,
            partId: line.partId,
            action: "INSTALL",
            performedOn: businessDateToDateColumn(order.performedOn),
            odometerKm: order.record.odometerKm,
            position: line.position,
            operationId: issued.operationId,
            notes: line.notes,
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
          { partId: line.partId, vehicleId, action: "INSTALL" },
        );
      }
    }

    // 5. Maintenance completed by this order (M5 decides what resets).
    for (const [index, entry] of order.upkeep.entries()) {
      try {
        await createEventLocked(tx, actor, vehicleId, {
          ruleId: entry.ruleId,
          serviceRecordId: record.id,
          kind: entry.kind,
          performedOn: order.performedOn,
          datePrecision: "DAY",
          odometerKm: order.record.odometerKm,
          notes: entry.notes,
        });
      } catch (error) {
        lineError(error, `保养项目第 ${index + 1} 项`);
      }
    }

    // 6. Photos and invoices already uploaded for this vehicle.
    if (order.attachmentIds.length > 0) {
      await tx.workOrderFile.createMany({
        data: order.attachmentIds.map((attachmentId) => ({
          serviceRecordId: record.id,
          attachmentId,
          createdByUserId: actor.userId,
        })),
      });
    }

    // 7. Who bore the cost (M9): package uses are locked and counted here,
    // after parts and batches, so a package that runs out rolls it all back.
    if (order.coverage.length > 0) {
      await addCoveragesLocked(
        tx,
        actor,
        vehicleId,
        record.id,
        order.coverage.map((entry) => ({
          ...entry.input,
          serviceItemId:
            entry.itemIndex === null ? null : itemIds[entry.itemIndex],
        })),
      );
    }

    await tx.workOrderDraft.update({
      where: { id: draftId },
      data: {
        status: "SUBMITTED",
        revision: locked.revision + 1,
        serviceRecordId: record.id,
        submittedAt: now,
        submittedByUserId: actor.userId,
        updatedByUserId: actor.userId,
        updatedAt: now,
      },
    });

    await audit(
      tx,
      actor,
      AuditAction.WORK_ORDER_SUBMITTED,
      "ServiceRecord",
      record.id,
      {
        vehicleId,
        draftId,
        itemCount: order.items.length,
        stockLineCount: order.stock.length,
        upkeepCount: order.upkeep.length,
        fileCount: order.attachmentIds.length,
        coverageCount: order.coverage.length,
      },
    );

    return { serviceRecordId: record.id, replayed: false };
  });
}

// ----------------------------------------------------------- corrections

async function recordVehicleId(recordId: string): Promise<string> {
  const record = await getPrismaClient().serviceRecord.findUnique({
    where: { id: recordId },
    select: { vehicleId: true },
  });
  if (!record) throw new WorkOrderError("NOT_FOUND");
  return record.vehicleId;
}

function sameNullableDecimal(left: unknown, right: string | null): boolean {
  if (left === null || left === undefined) return right === null;
  if (right === null) return false;
  return new Prisma.Decimal(String(left)).equals(new Prisma.Decimal(right));
}

/** Super admin: append a version of the work order number and labour. */
export async function correctWorkOrderInfo(
  actor: WorkOrderMutationContext,
  recordId: string,
  input: CorrectInfoInput,
) {
  const vehicleId = await recordVehicleId(recordId);

  return transaction(async (tx) => {
    await lockActor(tx, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: false,
    });
    await lockServiceRecordRow(tx, recordId);

    const latest = await tx.workOrderVersion.findFirst({
      where: { serviceRecordId: recordId },
      orderBy: { versionNumber: "desc" },
    });
    if (
      latest &&
      latest.orderNumber === input.orderNumber &&
      sameNullableDecimal(latest.laborHours, input.laborHours) &&
      sameNullableDecimal(latest.laborCost, input.laborCost)
    ) {
      throw new WorkOrderError("NO_CHANGES");
    }

    const versionNumber = (latest?.versionNumber ?? 0) + 1;
    await tx.workOrderVersion.create({
      data: {
        serviceRecordId: recordId,
        versionNumber,
        orderNumber: input.orderNumber,
        laborHours: input.laborHours,
        laborCost: input.laborCost,
        correctionReason: input.correctionReason,
        createdByUserId: actor.userId,
      },
    });

    await audit(
      tx,
      actor,
      AuditAction.WORK_ORDER_CORRECTED,
      "ServiceRecord",
      recordId,
      { vehicleId, change: "info", versionNumber },
    );

    return { versionNumber };
  });
}

/**
 * Super admin: correct the quantity of stock issued on a submitted order.
 * The old issue is reversed and the new quantity issued in the same
 * transaction (compensating movements, nothing deleted); a new line records
 * the change. Quantity 0 cancels the issue. Returns or installations of the
 * old issue must be dealt with first.
 */
export async function correctWorkOrderStockLine(
  actor: WorkOrderMutationContext,
  lineId: string,
  input: CorrectStockLineInput,
  now: Date = new Date(),
) {
  const identity = await getPrismaClient().workOrderPart.findUnique({
    where: { id: lineId },
    select: {
      partId: true,
      serviceRecordId: true,
      serviceRecord: { select: { vehicleId: true } },
    },
  });
  if (!identity) throw new WorkOrderError("NOT_FOUND");
  const vehicleId = identity.serviceRecord.vehicleId;

  return transaction(async (tx) => {
    await lockActor(tx, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: false,
    });
    await lockServiceRecordRow(tx, identity.serviceRecordId);
    const part = await lockPartRow(tx, identity.partId);
    const batches = await lockPartBatches(tx, identity.partId);

    const line = await tx.workOrderPart.findUniqueOrThrow({
      where: { id: lineId },
      select: {
        operationId: true,
        replacedBy: { select: { id: true } },
        operation: {
          select: {
            occurredOn: true,
            odometerKm: true,
            reversedBy: { select: { id: true } },
            movements: { select: { quantityDelta: true } },
          },
        },
        serviceRecord: {
          select: {
            versions: {
              orderBy: { versionNumber: "desc" },
              take: 1,
              select: { occurredAt: true, odometerKm: true },
            },
          },
        },
      },
    });
    if (line.replacedBy) throw new WorkOrderError("LINE_REPLACED");

    // An issue already reversed elsewhere (M7 admin reversal) counts as 0.
    const live = line.operation !== null && line.operation.reversedBy === null;
    const previous =
      live && line.operation
        ? subtractDecimal(
            "0",
            sumQuantities(
              line.operation.movements.map((movement) =>
                String(movement.quantityDelta),
              ),
            ),
            QUANTITY_SCALE,
          )
        : "0.000";
    if (
      input.batchId === null &&
      compareDecimal(previous, input.quantity, QUANTITY_SCALE) === 0
    ) {
      throw new WorkOrderError("NO_CHANGES");
    }

    const key = (step: string) =>
      derivedKey("work-order-correction", lineId, step);
    const hash = requestHash(`work-order-correction:${lineId}`, input);

    if (live && line.operationId) {
      await reverseLocked(tx, actor, batches, line.operationId, {
        idempotencyKey: key("reverse"),
        requestHash: hash,
        reason: input.correctionReason,
        now,
      });
    }

    let operationId: string | null = null;
    if (compareDecimal(input.quantity, "0", QUANTITY_SCALE) > 0) {
      if (part.isArchived) throw new InventoryError("PART_ARCHIVED");
      const latest = line.serviceRecord.versions[0];
      const occurredOn = line.operation
        ? dateColumnToBusinessDate(line.operation.occurredOn)
        : latest
          ? businessDateOf(latest.occurredAt)
          : businessToday(now);
      const odometer = line.operation
        ? line.operation.odometerKm
        : (latest?.odometerKm ?? null);
      const issued = await issueLocked(tx, actor, batches, {
        idempotencyKey: key("issue"),
        requestHash: hash,
        partId: identity.partId,
        vehicleId,
        quantity: input.quantity,
        batchId: input.batchId,
        occurredOn,
        odometerKm: odometer === null ? null : String(odometer),
        notes: null,
      });
      operationId = issued.operationId;
    }

    const created = await tx.workOrderPart.create({
      data: {
        serviceRecordId: identity.serviceRecordId,
        partId: identity.partId,
        operationId,
        replacesLineId: lineId,
        correctionReason: input.correctionReason,
        createdByUserId: actor.userId,
      },
      select: { id: true },
    });

    await audit(
      tx,
      actor,
      AuditAction.WORK_ORDER_CORRECTED,
      "ServiceRecord",
      identity.serviceRecordId,
      {
        vehicleId,
        change: "stock",
        replacesLineId: lineId,
        lineId: created.id,
        quantity: input.quantity,
      },
    );

    return { lineId: created.id };
  });
}
