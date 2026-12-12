import "server-only";

import { dateColumnToBusinessDate } from "@/lib/business-date";
import {
  COST_SCALE,
  MONEY_SCALE,
  QUANTITY_SCALE,
  formatQuantity,
  fromUnits,
  normalizeDecimal,
  subtractDecimal,
  sumQuantities,
  toUnits,
} from "@/lib/inventory-math";
import {
  emptyWorkOrderPayload,
  consumptionCost,
  type WorkOrderDraftPageDto,
  type WorkOrderDraftSummaryDto,
  type WorkOrderSectionDto,
  type WorkOrderStockLineDto,
} from "@/lib/work-order-types";
import { getPrismaClient } from "@/server/db/prisma";
import { knowledgeVehicleWhere } from "@/server/knowledge/knowledge-actor";
import { getCoverageOptions } from "@/server/warranty/warranty-queries";

import { workOrderPayloadSchema } from "./work-order-validation";

type Viewer = { id: string; role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER" };

const qty = (value: unknown) => normalizeDecimal(String(value), QUANTITY_SCALE);
const decimalOrNull = (value: unknown, scale: number) =>
  value === null || value === undefined
    ? null
    : normalizeDecimal(String(value), scale);

async function findVisibleVehicle(viewer: Viewer, vehicleId: string) {
  return getPrismaClient().vehicle.findFirst({
    where: { id: vehicleId, ...knowledgeVehicleWhere(viewer) },
    select: { id: true, name: true, status: true },
  });
}

/** Open drafts of a vehicle, for its service page. */
export async function getWorkOrderDraftsForUser(
  viewer: Viewer,
  vehicleId: string,
): Promise<WorkOrderDraftSummaryDto[] | null> {
  const vehicle = await findVisibleVehicle(viewer, vehicleId);
  if (!vehicle) return null;

  const drafts = await getPrismaClient().workOrderDraft.findMany({
    where: { vehicleId, status: "DRAFT" },
    orderBy: { updatedAt: "desc" },
    take: 50,
    select: {
      id: true,
      title: true,
      revision: true,
      updatedAt: true,
      updatedBy: { select: { displayName: true } },
    },
  });

  return drafts.map((draft) => ({
    id: draft.id,
    title: draft.title,
    revision: draft.revision,
    updatedAt: draft.updatedAt.toISOString(),
    updatedByName: draft.updatedBy.displayName,
  }));
}

/** Draft editor: the draft plus what can be picked (parts, rules, files). */
export async function getWorkOrderDraftPageForUser(
  viewer: Viewer,
  vehicleId: string,
  draftId: string,
): Promise<WorkOrderDraftPageDto | null> {
  const vehicle = await findVisibleVehicle(viewer, vehicleId);
  if (!vehicle) return null;

  const prisma = getPrismaClient();
  const draft = await prisma.workOrderDraft.findFirst({
    where: { id: draftId, vehicleId },
    include: {
      createdBy: { select: { displayName: true } },
      updatedBy: { select: { displayName: true } },
    },
  });
  if (!draft) return null;

  const [parts, fits, rules, files] = await Promise.all([
    prisma.part.findMany({
      where: { isArchived: false },
      orderBy: { name: "asc" },
      take: 500,
      select: {
        id: true,
        name: true,
        stockUnit: true,
        oemNumber: true,
        batches: {
          where: { onHand: { gt: 0 } },
          orderBy: [{ receivedOn: "asc" }, { createdAt: "asc" }, { id: "asc" }],
          select: { id: true, receivedOn: true, onHand: true, location: true },
        },
      },
    }),
    prisma.partCompatibility.findMany({
      where: { vehicleId },
      orderBy: { createdAt: "desc" },
      select: { partId: true, status: true },
    }),
    prisma.maintenanceRule.findMany({
      where: { vehicleId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: { itemName: true, action: true, kind: true, isActive: true },
        },
      },
    }),
    prisma.attachment.findMany({
      where: { vehicleId, status: "ACTIVE" },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { id: true, originalName: true, createdAt: true },
    }),
  ]);

  const fitByPart = new Map<string, string>();
  for (const fit of fits) {
    if (!fitByPart.has(fit.partId)) fitByPart.set(fit.partId, fit.status);
  }

  const payload = workOrderPayloadSchema.safeParse(draft.payload);
  // Every package not voided is offered; dates and mileage are checked
  // against the order when it is submitted.
  const coverage = await getCoverageOptions(vehicleId, null, null);

  return {
    vehicle,
    draft: {
      id: draft.id,
      status: draft.status,
      revision: draft.revision,
      title: draft.title,
      payload: payload.success ? payload.data : emptyWorkOrderPayload(),
      serviceRecordId: draft.serviceRecordId,
      createdByName: draft.createdBy.displayName,
      updatedAt: draft.updatedAt.toISOString(),
      updatedByName: draft.updatedBy.displayName,
    },
    canDiscard:
      draft.status === "DRAFT" &&
      (viewer.role === "SUPER_ADMIN" || draft.createdByUserId === viewer.id),
    options: {
      parts: parts.map((part) => {
        const batches = part.batches.map((batch) => ({
          id: batch.id,
          label: `${dateColumnToBusinessDate(batch.receivedOn)} 入库${
            batch.location ? ` · ${batch.location}` : ""
          } · 现存 ${formatQuantity(qty(batch.onHand))}`,
          onHand: qty(batch.onHand),
        }));
        return {
          id: part.id,
          name: part.name,
          stockUnit: part.stockUnit,
          oemNumber: part.oemNumber,
          onHand: sumQuantities(batches.map((batch) => batch.onHand)),
          fitStatus: fitByPart.get(part.id) ?? null,
          batches,
        };
      }),
      rules: rules.flatMap((rule) => {
        const latest = rule.versions[0];
        if (!latest || !latest.isActive) return [];
        return [
          {
            id: rule.id,
            itemName: latest.itemName,
            action: latest.action,
            kind: latest.kind,
          },
        ];
      }),
      files: files.map((file) => ({
        id: file.id,
        originalName: file.originalName,
        createdAt: file.createdAt.toISOString(),
      })),
      coverage,
    },
  };
}

/** Everything a submitted work order linked, for the record's detail page. */
export async function getWorkOrderSectionForUser(
  viewer: Viewer,
  vehicleId: string,
  recordId: string,
): Promise<WorkOrderSectionDto | null> {
  const vehicle = await findVisibleVehicle(viewer, vehicleId);
  if (!vehicle) return null;

  const prisma = getPrismaClient();
  const record = await prisma.serviceRecord.findFirst({
    where: { id: recordId, vehicleId },
    select: {
      orderDraft: { select: { id: true } },
      orderInfo: {
        orderBy: { versionNumber: "desc" },
        include: { createdBy: { select: { displayName: true } } },
      },
      orderParts: {
        orderBy: { createdAt: "asc" },
        include: {
          part: { select: { name: true, stockUnit: true } },
          createdBy: { select: { displayName: true } },
          replacedBy: { select: { id: true } },
          operation: {
            select: {
              reversedBy: { select: { id: true } },
              movements: { select: { quantityDelta: true, unitCost: true } },
              derived: {
                where: { kind: "RETURN_FROM_USE", reversedBy: null },
                select: {
                  movements: {
                    select: { quantityDelta: true, unitCost: true },
                  },
                },
              },
              installations: {
                where: { voidedAt: null },
                select: { id: true },
              },
            },
          },
        },
      },
      upkeepEvents: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          ruleId: true,
          rule: {
            select: {
              versions: {
                orderBy: { versionNumber: "desc" },
                take: 1,
                select: { itemName: true },
              },
            },
          },
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            select: { kind: true, performedOn: true, isVoided: true },
          },
        },
      },
      orderFiles: {
        orderBy: { createdAt: "asc" },
        select: {
          attachment: {
            select: { id: true, originalName: true, status: true },
          },
        },
      },
    },
  });
  if (!record) return null;

  let stockUnits = BigInt(0);
  let stockUnknown = 0;

  const stockLines: WorkOrderStockLineDto[] = record.orderParts.map((line) => {
    const operation = line.operation;
    const issued = operation
      ? subtractDecimal(
          "0",
          sumQuantities(
            operation.movements.map((movement) => qty(movement.quantityDelta)),
          ),
          QUANTITY_SCALE,
        )
      : "0.000";
    const returned = operation
      ? sumQuantities(
          operation.derived.flatMap((ret) =>
            ret.movements.map((movement) => qty(movement.quantityDelta)),
          ),
        )
      : "0.000";
    const reversed = operation?.reversedBy !== null && operation !== null;

    // Cost of what stayed in use: issued minus returned, per movement cost.
    const outflows = operation
      ? operation.movements.map((movement) => ({
          quantity: subtractDecimal("0", qty(movement.quantityDelta), 3),
          unitCost: decimalOrNull(movement.unitCost, COST_SCALE),
        }))
      : [];
    const issuedCost = consumptionCost(outflows);
    // Returns went back at the batch cost they carry; subtract them.
    const returnedCost = consumptionCost(
      operation
        ? operation.derived.flatMap((ret) =>
            ret.movements.map((movement) => ({
              quantity: qty(movement.quantityDelta),
              unitCost: decimalOrNull(movement.unitCost, COST_SCALE),
            })),
          )
        : [],
    );
    let cost = subtractDecimal(
      issuedCost.total,
      returnedCost.total,
      MONEY_SCALE,
    );
    if (reversed) cost = "0.00";

    if (!line.replacedBy) {
      stockUnits += toUnits(cost, MONEY_SCALE);
      if (!reversed) stockUnknown += issuedCost.unknownCount;
    }

    return {
      id: line.id,
      partId: line.partId,
      partName: line.part.name,
      stockUnit: line.part.stockUnit,
      operationId: line.operationId,
      quantity: issued,
      returnedQuantity: returned,
      cost,
      unknownCostCount: issuedCost.unknownCount,
      reversed,
      installCount: operation?.installations.length ?? 0,
      replacesLineId: line.replacesLineId,
      replacedByLineId: line.replacedBy?.id ?? null,
      correctionReason: line.correctionReason,
      createdAt: line.createdAt.toISOString(),
      createdByName: line.createdBy.displayName,
    };
  });

  return {
    draftId: record.orderDraft?.id ?? null,
    info: record.orderInfo.map((version) => ({
      versionNumber: version.versionNumber,
      orderNumber: version.orderNumber,
      laborHours: decimalOrNull(version.laborHours, 2),
      laborCost: decimalOrNull(version.laborCost, MONEY_SCALE),
      correctionReason: version.correctionReason,
      createdAt: version.createdAt.toISOString(),
      createdByName: version.createdBy.displayName,
    })),
    stockLines,
    upkeep: record.upkeepEvents.map((event) => {
      const latest = event.versions[0];
      return {
        eventId: event.id,
        ruleId: event.ruleId,
        itemName: event.rule.versions[0]?.itemName ?? "保养项目",
        kind: latest?.kind ?? "OTHER",
        performedOn: latest?.performedOn
          ? dateColumnToBusinessDate(latest.performedOn)
          : null,
        voided: latest?.isVoided ?? false,
      };
    }),
    files: record.orderFiles
      .filter((file) => file.attachment.status === "ACTIVE")
      .map((file) => ({
        attachmentId: file.attachment.id,
        originalName: file.attachment.originalName,
      })),
    stockCost: fromUnits(stockUnits, MONEY_SCALE),
    stockUnknownCostCount: stockUnknown,
  };
}
