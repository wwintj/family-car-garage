import "server-only";

import { dateColumnToBusinessDate } from "@/lib/business-date";
import {
  COST_SCALE,
  MONEY_SCALE,
  QUANTITY_SCALE,
  addDecimal,
  compareDecimal,
  normalizeDecimal,
  stockValue,
  subtractDecimal,
  sumQuantities,
} from "@/lib/inventory-math";
import {
  REVERSIBLE_OPERATION_KINDS,
  type BatchDto,
  type FitDto,
  type InstallationDto,
  type LastPurchaseDto,
  type LowStockDto,
  type OperationDto,
  type OperationKindName,
  type PartDetailDto,
  type PartListItemDto,
  type PartOptionDto,
  type PricePointDto,
  type PurchaseDto,
  type ShoppingPageDto,
  type VehicleOptionDto,
  type VehicleRefDto,
  type VehiclePartActivityDto,
  channelLabel,
} from "@/lib/inventory-types";
import { getPrismaClient } from "@/server/db/prisma";
import {
  knowledgeVehicleWhere,
  type KnowledgeViewer,
} from "@/server/knowledge/knowledge-actor";

type Viewer = Pick<KnowledgeViewer, "id" | "role">;

const MAX_OPERATIONS = 2000;
const MAX_PURCHASES = 200;

const qty = (value: unknown) => normalizeDecimal(String(value), QUANTITY_SCALE);
const money = (value: unknown) => normalizeDecimal(String(value), MONEY_SCALE);
const cost = (value: unknown) => normalizeDecimal(String(value), COST_SCALE);
const optional = <T>(value: unknown, map: (value: unknown) => T): T | null =>
  value === null || value === undefined ? null : map(value);
const day = (value: Date) => dateColumnToBusinessDate(value);

/** Vehicles the viewer may see (archived included), for ACL-aware labels. */
async function visibleVehicles(viewer: Viewer) {
  const vehicles = await getPrismaClient().vehicle.findMany({
    where: knowledgeVehicleWhere(viewer),
    select: { id: true, name: true, status: true },
    orderBy: { name: "asc" },
  });
  return new Map(vehicles.map((vehicle) => [vehicle.id, vehicle]));
}

function vehicleRef(
  vehicles: Map<string, { id: string; name: string }>,
  vehicleId: string | null,
): VehicleRefDto {
  if (!vehicleId) return null;
  const vehicle = vehicles.get(vehicleId);
  return vehicle
    ? { kind: "visible", id: vehicle.id, name: vehicle.name }
    : { kind: "hidden" };
}

/** Active vehicles the viewer may act on. */
export async function getVehicleOptions(
  viewer: Viewer,
): Promise<VehicleOptionDto[]> {
  const vehicles = await visibleVehicles(viewer);
  return [...vehicles.values()]
    .filter((vehicle) => vehicle.status === "ACTIVE")
    .map((vehicle) => ({ id: vehicle.id, name: vehicle.name }));
}

async function onHandByPart(partIds?: string[]) {
  const sums = await getPrismaClient().inventoryBatch.groupBy({
    by: ["partId"],
    where: partIds ? { partId: { in: partIds } } : undefined,
    _sum: { onHand: true },
  });
  return new Map(sums.map((row) => [row.partId, qty(row._sum.onHand ?? "0")]));
}

function isLow(onHand: string, threshold: string | null): boolean {
  return (
    threshold !== null && compareDecimal(onHand, threshold, QUANTITY_SCALE) < 0
  );
}

export async function listParts(options: {
  query: string | null;
  includeArchived: boolean;
  lowOnly: boolean;
}): Promise<PartListItemDto[]> {
  const query = options.query?.trim();
  const parts = await getPrismaClient().part.findMany({
    where: {
      ...(options.includeArchived ? {} : { isArchived: false }),
      ...(query
        ? {
            OR: [
              { name: { contains: query } },
              { brand: { contains: query } },
              { oemNumber: { contains: query } },
              { manufacturerNumber: { contains: query } },
              { specification: { contains: query } },
            ],
          }
        : {}),
    },
    orderBy: [{ isArchived: "asc" }, { name: "asc" }],
    take: 500,
  });
  const stock = await onHandByPart(parts.map((part) => part.id));

  return parts
    .map((part) => {
      const onHand = stock.get(part.id) ?? "0.000";
      const threshold = optional(part.lowStockThreshold, qty);
      return {
        id: part.id,
        name: part.name,
        category: part.category,
        brand: part.brand,
        oemNumber: part.oemNumber,
        manufacturerNumber: part.manufacturerNumber,
        specification: part.specification,
        stockUnit: part.stockUnit,
        quality: part.quality,
        lowStockThreshold: threshold,
        notes: part.notes,
        isArchived: part.isArchived,
        onHand,
        isLow: !part.isArchived && isLow(onHand, threshold),
      };
    })
    .filter((part) => !options.lowOnly || part.isLow);
}

export async function listPartOptions(): Promise<PartOptionDto[]> {
  const parts = await getPrismaClient().part.findMany({
    where: { isArchived: false },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      stockUnit: true,
      brand: true,
      oemNumber: true,
    },
    take: 1000,
  });
  return parts;
}

const lastPurchaseSelect = {
  unitCost: true,
  purchase: {
    select: {
      id: true,
      purchasedOn: true,
      channel: true,
      channelName: true,
      sellerName: true,
      productUrl: true,
      shareCode: true,
    },
  },
} as const;

async function lastPurchases(
  partIds: string[],
): Promise<Map<string, LastPurchaseDto>> {
  const lines = await getPrismaClient().partPurchaseLine.findMany({
    where: { partId: { in: partIds }, purchase: { status: "ACTIVE" } },
    orderBy: [
      { purchase: { purchasedOn: "desc" } },
      { purchase: { createdAt: "desc" } },
    ],
    select: { partId: true, ...lastPurchaseSelect },
  });
  const result = new Map<string, LastPurchaseDto>();
  for (const line of lines) {
    if (result.has(line.partId)) continue;
    result.set(line.partId, {
      purchaseId: line.purchase.id,
      purchasedOn: day(line.purchase.purchasedOn),
      channel: line.purchase.channel,
      channelName: line.purchase.channelName,
      sellerName: line.purchase.sellerName,
      productUrl: line.purchase.productUrl,
      shareCode: line.purchase.shareCode,
      unitCost: cost(line.unitCost),
    });
  }
  return result;
}

export async function getPartDetail(
  viewer: Viewer,
  partId: string,
): Promise<PartDetailDto | null> {
  const prisma = getPrismaClient();
  const part = await prisma.part.findUnique({ where: { id: partId } });
  if (!part) return null;

  const vehicles = await visibleVehicles(viewer);

  const [batches, operations, fits, lines, installations] = await Promise.all([
    prisma.inventoryBatch.findMany({
      where: { partId },
      orderBy: [{ receivedOn: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      include: {
        purchaseLine: {
          select: {
            purchase: {
              select: {
                id: true,
                channel: true,
                channelName: true,
                purchasedOn: true,
              },
            },
          },
        },
      },
    }),
    prisma.inventoryOperation.findMany({
      where: { partId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: MAX_OPERATIONS,
      include: {
        movements: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
        reversedBy: { select: { id: true } },
        createdBy: { select: { displayName: true } },
      },
    }),
    prisma.partCompatibility.findMany({
      where: { partId, vehicleId: { in: [...vehicles.keys()] } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: { createdBy: { select: { displayName: true } } },
    }),
    prisma.partPurchaseLine.findMany({
      where: { partId },
      orderBy: [
        { purchase: { purchasedOn: "desc" } },
        { purchase: { createdAt: "desc" } },
      ],
      include: {
        purchase: {
          select: {
            id: true,
            purchasedOn: true,
            channel: true,
            channelName: true,
            sellerName: true,
            productUrl: true,
            shareCode: true,
            status: true,
          },
        },
      },
    }),
    prisma.partInstallation.findMany({
      where: { partId },
      orderBy: [{ performedOn: "desc" }, { createdAt: "desc" }],
      include: { createdBy: { select: { displayName: true } } },
    }),
  ]);

  const batchDtos: BatchDto[] = batches.map((batch) => {
    const purchase = batch.purchaseLine?.purchase ?? null;
    return {
      id: batch.id,
      receivedOn: day(batch.receivedOn),
      quantityReceived: qty(batch.quantityReceived),
      onHand: qty(batch.onHand),
      unitCost: optional(batch.unitCost, cost),
      condition: batch.condition,
      location: batch.location,
      openedOn: batch.openedOn ? day(batch.openedOn) : null,
      purchaseId: purchase?.id ?? null,
      purchaseLabel: purchase
        ? `${day(purchase.purchasedOn)} ${channelLabel(purchase.channel, purchase.channelName)}`
        : null,
    };
  });

  const onHand = sumQuantities(batchDtos.map((batch) => batch.onHand));
  let value = "0.00";
  let hasUnknownCost = false;
  for (const batch of batchDtos) {
    if (compareDecimal(batch.onHand, "0", QUANTITY_SCALE) === 0) continue;
    if (batch.unitCost === null) {
      hasUnknownCost = true;
      continue;
    }
    value = addDecimal(
      value,
      stockValue(batch.onHand, batch.unitCost),
      MONEY_SCALE,
    );
  }

  // Net still-returnable quantity of each issue.
  const netOf = (operation: (typeof operations)[number]) =>
    sumQuantities(
      operation.movements.map((movement) => qty(movement.quantityDelta)),
    );
  const byId = new Map(
    operations.map((operation) => [operation.id, operation]),
  );
  const returned = new Map<string, string>();
  for (const operation of operations) {
    if (operation.kind !== "RETURN_FROM_USE" || !operation.sourceOperationId)
      continue;
    let net = netOf(operation);
    if (operation.reversedBy) {
      const reversal = byId.get(operation.reversedBy.id);
      if (reversal) net = addDecimal(net, netOf(reversal), QUANTITY_SCALE);
    }
    returned.set(
      operation.sourceOperationId,
      addDecimal(
        returned.get(operation.sourceOperationId) ?? "0",
        net,
        QUANTITY_SCALE,
      ),
    );
  }

  const operationDtos: OperationDto[] = operations.map((operation) => {
    const net = netOf(operation);
    const returnable =
      operation.kind === "ISSUE" && !operation.reversedBy
        ? subtractDecimal(
            subtractDecimal("0", net, QUANTITY_SCALE),
            returned.get(operation.id) ?? "0",
            QUANTITY_SCALE,
          )
        : null;
    return {
      id: operation.id,
      kind: operation.kind,
      occurredOn: day(operation.occurredOn),
      netQuantity: net,
      vehicle: vehicleRef(vehicles, operation.vehicleId),
      odometerKm: optional(operation.odometerKm, (v) =>
        normalizeDecimal(String(v), 1),
      ),
      refundAmount: optional(operation.refundAmount, money),
      reason: operation.reason,
      notes: operation.notes,
      createdByName: operation.createdBy.displayName,
      createdAt: operation.createdAt.toISOString(),
      purchaseId: operation.purchaseId,
      sourceOperationId: operation.sourceOperationId,
      reversesOperationId: operation.reversesOperationId,
      reversedByOperationId: operation.reversedBy?.id ?? null,
      returnableQuantity: returnable,
      movements: operation.movements.map((movement) => ({
        batchId: movement.batchId,
        quantityDelta: qty(movement.quantityDelta),
        unitCost: optional(movement.unitCost, cost),
      })),
    };
  });

  const fitsByVehicle = new Map<string, FitDto>();
  for (const fit of fits) {
    const entry = {
      status: fit.status,
      evidence: fit.evidence,
      createdByName: fit.createdBy.displayName,
      createdAt: fit.createdAt.toISOString(),
    };
    const current = fitsByVehicle.get(fit.vehicleId);
    if (current) {
      current.history.push(entry);
    } else {
      fitsByVehicle.set(fit.vehicleId, {
        vehicleId: fit.vehicleId,
        vehicleName: vehicles.get(fit.vehicleId)!.name,
        ...entry,
        history: [entry],
      });
    }
  }

  const priceHistory: PricePointDto[] = lines.map((line) => ({
    purchaseId: line.purchase.id,
    purchasedOn: day(line.purchase.purchasedOn),
    channel: line.purchase.channel,
    channelName: line.purchase.channelName,
    sellerName: line.purchase.sellerName,
    purchaseQuantity: qty(line.purchaseQuantity),
    purchaseUnit: line.purchaseUnit,
    lineTotal: money(line.lineTotal),
    unitCost: cost(line.unitCost),
    status: line.purchase.status,
  }));
  const last = lines.find((line) => line.purchase.status === "ACTIVE");

  const threshold = optional(part.lowStockThreshold, qty);

  return {
    id: part.id,
    fields: {
      name: part.name,
      category: part.category,
      brand: part.brand,
      oemNumber: part.oemNumber,
      manufacturerNumber: part.manufacturerNumber,
      specification: part.specification,
      stockUnit: part.stockUnit,
      quality: part.quality,
      lowStockThreshold: threshold,
      notes: part.notes,
    },
    isArchived: part.isArchived,
    createdAt: part.createdAt.toISOString(),
    updatedAt: part.updatedAt.toISOString(),
    onHand,
    isLow: !part.isArchived && isLow(onHand, threshold),
    stockValue: value,
    hasUnknownCost,
    batches: batchDtos,
    operations: operationDtos,
    fits: [...fitsByVehicle.values()],
    priceHistory,
    lastPurchase: last
      ? {
          purchaseId: last.purchase.id,
          purchasedOn: day(last.purchase.purchasedOn),
          channel: last.purchase.channel,
          channelName: last.purchase.channelName,
          sellerName: last.purchase.sellerName,
          productUrl: last.purchase.productUrl,
          shareCode: last.purchase.shareCode,
          unitCost: cost(last.unitCost),
        }
      : null,
    installations: installations.map((installation) =>
      toInstallationDto(installation, vehicles, part.name),
    ),
    vehicleOptions: [...vehicles.values()]
      .filter((vehicle) => vehicle.status === "ACTIVE")
      .map((vehicle) => ({ id: vehicle.id, name: vehicle.name })),
    canAdmin: viewer.role === "SUPER_ADMIN",
  };
}

function toInstallationDto(
  installation: {
    id: string;
    vehicleId: string;
    partId: string;
    action: "INSTALL" | "REMOVE";
    performedOn: Date;
    odometerKm: unknown;
    position: string | null;
    operationId: string | null;
    notes: string | null;
    voidedAt: Date | null;
    voidReason: string | null;
    createdBy: { displayName: string };
  },
  vehicles: Map<string, { id: string; name: string }>,
  partName: string,
): InstallationDto {
  return {
    id: installation.id,
    vehicle: vehicleRef(vehicles, installation.vehicleId),
    partId: installation.partId,
    partName,
    action: installation.action,
    performedOn: day(installation.performedOn),
    odometerKm: optional(installation.odometerKm, (v) =>
      normalizeDecimal(String(v), 1),
    ),
    position: installation.position,
    operationId: installation.operationId,
    // Notes of another vehicle's installation are not shown.
    notes: vehicles.has(installation.vehicleId) ? installation.notes : null,
    createdByName: installation.createdBy.displayName,
    voided: installation.voidedAt
      ? {
          at: installation.voidedAt.toISOString(),
          reason: installation.voidReason,
        }
      : null,
  };
}

const purchaseInclude = {
  lines: {
    orderBy: { lineNumber: "asc" },
    include: {
      part: { select: { name: true, stockUnit: true } },
      batch: { select: { id: true, onHand: true, quantityReceived: true } },
    },
  },
  voucher: { select: { id: true, originalName: true, vehicleId: true } },
  createdBy: { select: { displayName: true } },
  operations: {
    where: { kind: "RETURN_TO_SELLER" },
    select: { refundAmount: true, reversedBy: { select: { id: true } } },
  },
} as const;

async function loadPurchases(where: { id?: string }, take: number) {
  return getPrismaClient().partPurchase.findMany({
    where,
    orderBy: [{ purchasedOn: "desc" }, { createdAt: "desc" }],
    take,
    include: purchaseInclude,
  });
}

function toPurchaseDto(
  purchase: Awaited<ReturnType<typeof loadPurchases>>[number],
  vehicles: Map<string, { id: string; name: string }>,
  viewer: Viewer,
): PurchaseDto {
  const lineTotals = purchase.lines.map((line) => money(line.lineTotal));
  let total = lineTotals.reduce(
    (sum, value) => addDecimal(sum, value, MONEY_SCALE),
    "0",
  );
  if (purchase.shippingFee !== null) {
    total = addDecimal(total, money(purchase.shippingFee), MONEY_SCALE);
  }
  const refunded = purchase.operations
    .filter(
      (operation) => !operation.reversedBy && operation.refundAmount !== null,
    )
    .reduce(
      (sum, operation) =>
        addDecimal(sum, money(operation.refundAmount), MONEY_SCALE),
      "0",
    );
  const untouched = purchase.lines.every(
    (line) =>
      line.batch !== null &&
      compareDecimal(
        qty(line.batch.onHand),
        qty(line.batch.quantityReceived),
        QUANTITY_SCALE,
      ) === 0,
  );
  const voucherVisible =
    purchase.voucher !== null && vehicles.has(purchase.voucher.vehicleId);

  return {
    id: purchase.id,
    channel: purchase.channel,
    channelName: purchase.channelName,
    orderNumber: purchase.orderNumber,
    productUrl: purchase.productUrl,
    shareCode: purchase.shareCode,
    sellerName: purchase.sellerName,
    purchasedOn: day(purchase.purchasedOn),
    paidOn: purchase.paidOn ? day(purchase.paidOn) : null,
    shippingFee: optional(purchase.shippingFee, money),
    condition: purchase.condition,
    warrantyNote: purchase.warrantyNote,
    notes: purchase.notes,
    vehicle: vehicleRef(vehicles, purchase.vehicleId),
    voucher: voucherVisible
      ? {
          attachmentId: purchase.voucher!.id,
          name: purchase.voucher!.originalName,
        }
      : null,
    status: purchase.status,
    voidedAt: purchase.voidedAt?.toISOString() ?? null,
    voidReason: purchase.voidReason,
    createdByName: purchase.createdBy.displayName,
    createdAt: purchase.createdAt.toISOString(),
    total: normalizeDecimal(total, MONEY_SCALE),
    refunded: normalizeDecimal(refunded, MONEY_SCALE),
    lines: purchase.lines.map((line) => ({
      lineNumber: line.lineNumber,
      partId: line.partId,
      partName: line.part.name,
      stockUnit: line.part.stockUnit,
      purchaseQuantity: qty(line.purchaseQuantity),
      purchaseUnit: line.purchaseUnit,
      unitsPerPurchaseUnit: normalizeDecimal(
        String(line.unitsPerPurchaseUnit),
        4,
      ),
      stockQuantity: qty(line.stockQuantity),
      lineTotal: money(line.lineTotal),
      unitCost: cost(line.unitCost),
      batchId: line.batch?.id ?? null,
      batchOnHand: line.batch ? qty(line.batch.onHand) : null,
    })),
    canVoid:
      viewer.role === "SUPER_ADMIN" &&
      purchase.status === "ACTIVE" &&
      untouched,
  };
}

export async function listPurchases(viewer: Viewer): Promise<PurchaseDto[]> {
  const [purchases, vehicles] = await Promise.all([
    loadPurchases({}, MAX_PURCHASES),
    visibleVehicles(viewer),
  ]);
  return purchases.map((purchase) => toPurchaseDto(purchase, vehicles, viewer));
}

/** Active attachments of the viewer's active vehicles, as voucher options. */
export async function getVoucherOptions(viewer: Viewer) {
  const vehicles = await getVehicleOptions(viewer);
  const attachments = await getPrismaClient().attachment.findMany({
    where: {
      status: "ACTIVE",
      vehicleId: { in: vehicles.map((vehicle) => vehicle.id) },
    },
    orderBy: { createdAt: "desc" },
    take: 300,
    select: { id: true, vehicleId: true, originalName: true },
  });
  return attachments.map((attachment) => ({
    id: attachment.id,
    vehicleId: attachment.vehicleId,
    name: attachment.originalName,
  }));
}

export async function getShoppingPage(): Promise<ShoppingPageDto> {
  const prisma = getPrismaClient();
  const [parts, items] = await Promise.all([
    prisma.part.findMany({
      where: { isArchived: false, lowStockThreshold: { not: null } },
      select: {
        id: true,
        name: true,
        stockUnit: true,
        lowStockThreshold: true,
      },
    }),
    prisma.partShoppingItem.findMany({
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 300,
      include: { createdBy: { select: { displayName: true } } },
    }),
  ]);
  const stock = await onHandByPart(parts.map((part) => part.id));
  const low = parts.filter((part) =>
    isLow(stock.get(part.id) ?? "0.000", qty(part.lowStockThreshold)),
  );
  const last = await lastPurchases(low.map((part) => part.id));
  const openPartIds = new Set(
    items
      .filter((item) => item.status === "OPEN" && item.partId)
      .map((item) => item.partId),
  );

  const lowStock: LowStockDto[] = low
    .map((part) => ({
      partId: part.id,
      name: part.name,
      stockUnit: part.stockUnit,
      onHand: stock.get(part.id) ?? "0.000",
      threshold: qty(part.lowStockThreshold),
      lastPurchase: last.get(part.id) ?? null,
      onList: openPartIds.has(part.id),
    }))
    .sort((left, right) => left.name.localeCompare(right.name, "zh-CN"));

  return {
    lowStock,
    items: items.map((item) => ({
      id: item.id,
      partId: item.partId,
      name: item.name,
      quantity: optional(item.quantity, qty),
      notes: item.notes,
      status: item.status,
      createdByName: item.createdBy.displayName,
      createdAt: item.createdAt.toISOString(),
      closedAt: item.closedAt?.toISOString() ?? null,
    })),
  };
}

/** Catalog activity of one vehicle (caller has already checked the ACL). */
export async function getVehiclePartActivity(
  viewer: Viewer,
  vehicleId: string,
): Promise<VehiclePartActivityDto> {
  const prisma = getPrismaClient();
  const vehicles = await visibleVehicles(viewer);
  if (!vehicles.has(vehicleId)) return { issues: [], installations: [] };

  const [issues, installations] = await Promise.all([
    prisma.inventoryOperation.findMany({
      where: { vehicleId, kind: "ISSUE" },
      orderBy: [{ occurredOn: "desc" }, { createdAt: "desc" }],
      take: 500,
      include: {
        part: { select: { name: true, stockUnit: true } },
        movements: { select: { quantityDelta: true } },
        reversedBy: { select: { id: true } },
        orderPart: { select: { serviceRecordId: true } },
      },
    }),
    prisma.partInstallation.findMany({
      where: { vehicleId },
      orderBy: [{ performedOn: "desc" }, { createdAt: "desc" }],
      take: 500,
      include: {
        part: { select: { name: true } },
        createdBy: { select: { displayName: true } },
      },
    }),
  ]);

  return {
    issues: issues.map((issue) => ({
      operationId: issue.id,
      partId: issue.partId,
      partName: issue.part.name,
      stockUnit: issue.part.stockUnit,
      occurredOn: day(issue.occurredOn),
      quantity: subtractDecimal(
        "0",
        sumQuantities(
          issue.movements.map((movement) => qty(movement.quantityDelta)),
        ),
        QUANTITY_SCALE,
      ),
      odometerKm: optional(issue.odometerKm, (v) =>
        normalizeDecimal(String(v), 1),
      ),
      reversed: issue.reversedBy !== null,
      serviceRecordId: issue.orderPart?.serviceRecordId ?? null,
    })),
    installations: installations.map((installation) =>
      toInstallationDto(installation, vehicles, installation.part.name),
    ),
  };
}

export function canReverse(kind: OperationKindName): boolean {
  return REVERSIBLE_OPERATION_KINDS.includes(kind);
}
