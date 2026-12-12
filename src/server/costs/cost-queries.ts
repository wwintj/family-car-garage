import "server-only";

import {
  businessDateOf,
  businessToday,
  dateColumnToBusinessDate,
  type BusinessDate,
} from "@/lib/business-date";
import {
  buildCostReport,
  costPerKm,
  type CostBasis,
  type CostCategory,
  type CostEntry,
  type CostPeriod,
} from "@/lib/cost-report";
import type { CostComparisonDto, CostPageDto } from "@/lib/cost-types";
import {
  computeEfficiency,
  drivenDistance,
  type EfficiencyRecord,
} from "@/lib/energy-efficiency";
import {
  MONEY_SCALE,
  addDecimal,
  fromUnits,
  toUnits,
} from "@/lib/inventory-math";
import { buildOdometerTimeline } from "@/lib/odometer-timeline";
import { getPrismaClient } from "@/server/db/prisma";
import { knowledgeVehicleWhere } from "@/server/knowledge/knowledge-actor";
import {
  loadVehicleReadings,
  toOdometerInputs,
} from "@/server/vehicle-observations/vehicle-observation-readings";

type Viewer = { id: string; role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER" };

/** Upper bound per source; a family stays far below it. */
export const MAX_ROWS_PER_SOURCE = 20_000;

const STOCK_USE_KINDS = new Set(["ISSUE", "RETURN_FROM_USE"]);
const STOCK_LOSS_KINDS = new Set(["SCRAP", "COUNT_ADJUST"]);

const money = (value: { toFixed(digits: number): string } | null) =>
  value === null ? null : value.toFixed(2);

export type CostData = {
  vehicles: {
    id: string;
    name: string;
    powertrain: CostPageDto["vehicles"][number]["powertrain"];
    status: CostPageDto["vehicles"][number]["status"];
  }[];
  entries: CostEntry[];
  energy: Map<string, EfficiencyRecord[]>;
  truncated: boolean;
};

/**
 * Every cost the viewer may see, as entries for both bases. Only the latest
 * version of each record counts; voided purchases, packages and expenses do
 * not. Household purchases and stock losses (no vehicle) are visible to all,
 * as purchase prices are (I1); anything tied to a vehicle follows the ACL.
 */
export async function loadCostData(viewer: Viewer): Promise<CostData> {
  const prisma = getPrismaClient();
  const vehicles = await prisma.vehicle.findMany({
    where: knowledgeVehicleWhere(viewer),
    orderBy: [{ status: "asc" }, { name: "asc" }],
    select: { id: true, name: true, powertrain: true, status: true },
  });
  const ids = vehicles.map((vehicle) => vehicle.id);
  const visible = new Set(ids);
  const take = MAX_ROWS_PER_SOURCE;

  const [
    energy,
    services,
    modLinks,
    purchases,
    operations,
    packages,
    expenses,
  ] = await Promise.all([
    prisma.energyRecord.findMany({
      where: { vehicleId: { in: ids } },
      take,
      select: {
        id: true,
        vehicleId: true,
        type: true,
        createdAt: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: {
            occurredAt: true,
            odometerKm: true,
            quantity: true,
            totalCost: true,
            costKind: true,
            isFullTank: true,
            endSoc: true,
            batteryKwh: true,
            qtyEstimated: true,
            stationName: true,
          },
        },
      },
    }),
    prisma.serviceRecord.findMany({
      where: { vehicleId: { in: ids } },
      take,
      select: {
        id: true,
        vehicleId: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: {
            type: true,
            occurredAt: true,
            title: true,
            totalCost: true,
          },
        },
      },
    }),
    prisma.modificationLink.findMany({
      where: {
        kind: "SERVICE_RECORD",
        voidedAt: null,
        serviceRecordId: { not: null },
      },
      select: { serviceRecordId: true },
    }),
    prisma.partPurchase.findMany({
      where: {
        status: "ACTIVE",
        OR: [{ vehicleId: null }, { vehicleId: { in: ids } }],
      },
      take,
      select: {
        id: true,
        vehicleId: true,
        channelName: true,
        sellerName: true,
        purchasedOn: true,
        paidOn: true,
        shippingFee: true,
        lines: {
          select: { lineTotal: true, part: { select: { name: true } } },
        },
      },
    }),
    prisma.inventoryOperation.findMany({
      where: {
        kind: {
          in: [
            "ISSUE",
            "RETURN_FROM_USE",
            "SCRAP",
            "COUNT_ADJUST",
            "REVERSAL",
            "RETURN_TO_SELLER",
          ],
        },
        OR: [{ vehicleId: null }, { vehicleId: { in: ids } }],
      },
      take,
      select: {
        id: true,
        kind: true,
        vehicleId: true,
        occurredOn: true,
        refundAmount: true,
        part: { select: { id: true, name: true } },
        purchase: { select: { status: true, vehicleId: true } },
        reverses: { select: { kind: true, vehicleId: true } },
        reversedBy: { select: { id: true } },
        movements: { select: { quantityDelta: true, unitCost: true } },
      },
    }),
    prisma.servicePackage.findMany({
      where: { vehicleId: { in: ids } },
      take,
      select: {
        id: true,
        vehicleId: true,
        createdAt: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: {
            name: true,
            pricePaid: true,
            purchasedOn: true,
            validFrom: true,
            validUntil: true,
            isVoided: true,
          },
        },
      },
    }),
    prisma.vehicleExpense.findMany({
      where: { vehicleId: { in: ids } },
      take,
      select: {
        id: true,
        vehicleId: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: {
            category: true,
            title: true,
            amount: true,
            paidOn: true,
            occurredOn: true,
            coverageStart: true,
            coverageEnd: true,
            isVoided: true,
          },
        },
      },
    }),
  ]);

  const truncated = [
    energy,
    services,
    purchases,
    operations,
    packages,
    expenses,
  ].some((rows) => rows.length >= take);
  const entries: CostEntry[] = [];
  const energyByVehicle = new Map<string, EfficiencyRecord[]>();
  const modified = new Set(modLinks.map((link) => link.serviceRecordId!));
  const day = (value: Date) => dateColumnToBusinessDate(value);
  const single = (date: BusinessDate, amount: string | null) => ({
    cash: { date, amount },
    consumption: { start: date, end: date, amount },
  });

  for (const record of energy) {
    const version = record.versions[0];
    if (!version) continue;
    const date = businessDateOf(version.occurredAt);
    entries.push({
      id: `energy:${record.id}`,
      source: "ENERGY",
      category: record.type === "FUEL" ? "FUEL" : "CHARGING",
      vehicleId: record.vehicleId,
      title: version.stationName ?? (record.type === "FUEL" ? "加油" : "充电"),
      href: `/dashboard/vehicles/${record.vehicleId}/energy/${record.id}`,
      estimated: version.costKind === "ESTIMATED",
      ...single(date, money(version.totalCost)),
    });
    const list = energyByVehicle.get(record.vehicleId) ?? [];
    list.push({
      id: record.id,
      type: record.type,
      occurredAt: version.occurredAt.toISOString(),
      createdAt: record.createdAt.toISOString(),
      odometerKm: version.odometerKm?.toString() ?? null,
      quantity: version.quantity?.toString() ?? null,
      isFullTank: version.isFullTank,
      endSoc: version.endSoc,
      batteryKwh: version.batteryKwh?.toString() ?? null,
      qtyEstimated: version.qtyEstimated,
    });
    energyByVehicle.set(record.vehicleId, list);
  }

  for (const record of services) {
    const version = record.versions[0];
    if (!version) continue;
    entries.push({
      id: `service:${record.id}`,
      source: "SERVICE",
      category: modified.has(record.id)
        ? "MODIFICATION"
        : version.type === "MAINTENANCE"
          ? "MAINTENANCE"
          : "REPAIR",
      vehicleId: record.vehicleId,
      title: version.title,
      href: `/dashboard/vehicles/${record.vehicleId}/service/${record.id}`,
      estimated: false,
      ...single(businessDateOf(version.occurredAt), money(version.totalCost)),
    });
  }

  for (const purchase of purchases) {
    let units = BigInt(0);
    for (const line of purchase.lines)
      units += toUnits(line.lineTotal.toFixed(2), MONEY_SCALE);
    if (purchase.shippingFee)
      units += toUnits(purchase.shippingFee.toFixed(2), MONEY_SCALE);
    const names = purchase.lines.map((line) => line.part.name);
    entries.push({
      id: `purchase:${purchase.id}`,
      source: "PURCHASE",
      category: "PARTS_PURCHASE",
      vehicleId: purchase.vehicleId,
      title: `${purchase.sellerName ?? purchase.channelName ?? "采购"}：${names.slice(0, 3).join("、")}${names.length > 3 ? " 等" : ""}`,
      href: "/dashboard/parts/purchases",
      estimated: false,
      cash: {
        date: day(purchase.paidOn ?? purchase.purchasedOn),
        amount: fromUnits(units, MONEY_SCALE),
      },
      consumption: null,
    });
  }

  for (const operation of operations) {
    if (operation.kind === "RETURN_TO_SELLER") {
      // A refund is negative cash, unless the purchase was voided or the
      // return itself was reversed.
      if (operation.reversedBy || operation.purchase?.status !== "ACTIVE")
        continue;
      const vehicleId = operation.purchase.vehicleId;
      if (vehicleId && !visible.has(vehicleId)) continue;
      if (!operation.refundAmount) continue;
      entries.push({
        id: `refund:${operation.id}`,
        source: "REFUND",
        category: "PARTS_PURCHASE",
        vehicleId,
        title: `退货退款：${operation.part.name}`,
        href: `/dashboard/parts/${operation.part.id}`,
        estimated: false,
        cash: {
          date: day(operation.occurredOn),
          amount: `-${operation.refundAmount.toFixed(2)}`,
        },
        consumption: null,
      });
      continue;
    }
    const kind =
      operation.kind === "REVERSAL" ? operation.reverses?.kind : operation.kind;
    if (!kind) continue;
    let category: CostCategory;
    let vehicleId: string | null;
    if (STOCK_USE_KINDS.has(kind)) {
      category = "STOCK_USE";
      vehicleId = operation.vehicleId ?? operation.reverses?.vehicleId ?? null;
      if (!vehicleId || !visible.has(vehicleId)) continue;
    } else if (STOCK_LOSS_KINDS.has(kind)) {
      category = "STOCK_LOSS";
      vehicleId = null;
    } else {
      continue;
    }
    let units = BigInt(0);
    let unknown = false;
    for (const movement of operation.movements) {
      if (movement.unitCost === null) {
        unknown = true;
        continue;
      }
      // Outflow (negative delta) is a cost; inflow (returns, reversals) gives it back.
      const quantity = movement.quantityDelta.negated().toFixed(3);
      const product =
        toUnits(quantity, 3) * toUnits(movement.unitCost.toFixed(4), 4);
      const divisor = BigInt(100_000);
      const negative = product < BigInt(0);
      const magnitude = negative ? -product : product;
      const rounded = (magnitude * BigInt(2) + divisor) / (divisor * BigInt(2));
      units += negative ? -rounded : rounded;
    }
    const date = day(operation.occurredOn);
    entries.push({
      id: `stock:${operation.id}`,
      source: "STOCK",
      category,
      vehicleId,
      title: `${operation.kind === "REVERSAL" ? "冲销：" : ""}${operation.part.name}`,
      href: `/dashboard/parts/${operation.part.id}`,
      estimated: false,
      cash: null,
      consumption: {
        start: date,
        end: date,
        amount: unknown ? null : fromUnits(units, MONEY_SCALE),
      },
    });
  }

  for (const pack of packages) {
    const version = pack.versions[0];
    if (!version || version.isVoided) continue;
    const paid = day(
      version.purchasedOn ??
        version.validFrom ??
        new Date(`${businessDateOf(pack.createdAt)}T00:00:00Z`),
    );
    const amount = money(version.pricePaid);
    const spread = version.validFrom && version.validUntil;
    entries.push({
      id: `package:${pack.id}`,
      source: "PACKAGE",
      category: "PACKAGE",
      vehicleId: pack.vehicleId,
      title: version.name,
      href: `/dashboard/vehicles/${pack.vehicleId}/warranty`,
      estimated: false,
      cash: { date: paid, amount },
      consumption: spread
        ? {
            start: day(version.validFrom!),
            end: day(version.validUntil!),
            amount,
          }
        : { start: paid, end: paid, amount },
    });
  }

  for (const expense of expenses) {
    const version = expense.versions[0];
    if (!version || version.isVoided) continue;
    const occurred = day(version.occurredOn);
    const amount = money(version.amount);
    entries.push({
      id: `expense:${expense.id}`,
      source: "EXPENSE",
      category: version.category,
      vehicleId: expense.vehicleId,
      title: version.title,
      href: `/dashboard/vehicles/${expense.vehicleId}/expenses`,
      estimated: false,
      cash: { date: version.paidOn ? day(version.paidOn) : occurred, amount },
      consumption:
        version.coverageStart && version.coverageEnd
          ? {
              start: day(version.coverageStart),
              end: day(version.coverageEnd),
              amount,
            }
          : { start: occurred, end: occurred, amount },
    });
  }

  return { vehicles, entries, energy: energyByVehicle, truncated };
}

/** Distance driven per vehicle in the period, from the unified odometer. */
async function loadDistances(
  vehicleIds: readonly string[],
  period: CostPeriod,
): Promise<
  Map<string, { km: string | null; conflict: boolean; resets: string[] }>
> {
  const result = new Map<
    string,
    { km: string | null; conflict: boolean; resets: string[] }
  >();
  const from = period.from
    ? new Date(`${period.from}T00:00:00+08:00`).toISOString()
    : null;
  const to = period.to
    ? new Date(
        new Date(`${period.to}T00:00:00+08:00`).getTime() + 86_400_000,
      ).toISOString()
    : null;
  for (const vehicleId of vehicleIds) {
    const readings = await loadVehicleReadings(getPrismaClient(), vehicleId);
    const timeline = buildOdometerTimeline(toOdometerInputs(readings));
    const distance = drivenDistance(
      timeline.entries.map((entry) => ({
        observedAt: entry.observedAt,
        odometerKm: entry.odometerKm,
        segment: entry.segment,
        conflict: entry.status === "CONFLICT",
      })),
      from,
      to,
    );
    result.set(vehicleId, {
      km: distance.km,
      conflict: distance.skippedConflict,
      resets: timeline.entries
        .filter((entry) => entry.startsSegment)
        .map((entry) => entry.observedAt),
    });
  }
  return result;
}

export function periodOf(
  year: string,
  month: string | null,
  firstDate: BusinessDate | null,
): { period: CostPeriod; label: string; granularity: "month" | "year" } {
  const today = businessToday();
  if (year === "all") {
    return {
      period: { from: firstDate ?? today, to: today },
      label: "全部时间",
      granularity: "year",
    };
  }
  if (month) {
    const mm = month.padStart(2, "0");
    const last = new Date(
      Date.UTC(Number(year), Number(month), 0),
    ).getUTCDate();
    return {
      period: {
        from: `${year}-${mm}-01`,
        to: `${year}-${mm}-${String(last).padStart(2, "0")}`,
      },
      label: `${year}年${Number(month)}月`,
      granularity: "month",
    };
  }
  return {
    period: { from: `${year}-01-01`, to: `${year}-12-31` },
    label: `${year}年`,
    granularity: "month",
  };
}

function firstDateOf(entries: readonly CostEntry[]): BusinessDate | null {
  let first: BusinessDate | null = null;
  for (const entry of entries) {
    for (const date of [entry.cash?.date, entry.consumption?.start]) {
      if (date && (!first || date < first)) first = date;
    }
  }
  return first;
}

export function filterEntries(
  entries: readonly CostEntry[],
  vehicleId: string | null,
): CostEntry[] {
  return vehicleId
    ? entries.filter((entry) => entry.vehicleId === vehicleId)
    : [...entries];
}

export async function getCostPageForUser(
  viewer: Viewer,
  query: {
    basis: CostBasis;
    year: string | null;
    month: string | null;
    vehicleId: string | null;
  },
): Promise<CostPageDto> {
  const data = await loadCostData(viewer);
  const vehicleId =
    query.vehicleId &&
    data.vehicles.some((vehicle) => vehicle.id === query.vehicleId)
      ? query.vehicleId
      : null;
  const entries = filterEntries(data.entries, vehicleId);
  const year = query.year ?? businessToday().slice(0, 4);
  const month = year === "all" ? null : query.month;
  const { period, label, granularity } = periodOf(
    year,
    month,
    firstDateOf(data.entries),
  );
  const report = buildCostReport(entries, query.basis, period, granularity);
  const other = buildCostReport(
    entries,
    query.basis === "CASH" ? "CONSUMPTION" : "CASH",
    period,
    granularity,
  );

  const cash = buildCostReport(data.entries, "CASH", period);
  const consumption = buildCostReport(data.entries, "CONSUMPTION", period);
  const totalsBy = (report: typeof cash) =>
    new Map(report.byVehicle.map((row) => [row.vehicleId, row]));
  const cashBy = totalsBy(cash);
  const consumptionBy = totalsBy(consumption);
  const shown = data.vehicles.filter(
    (vehicle) => !vehicleId || vehicle.id === vehicleId,
  );
  const distances = await loadDistances(
    shown.map((vehicle) => vehicle.id),
    period,
  );

  const comparison: CostComparisonDto[] = shown.map((vehicle) => {
    const c = cashBy.get(vehicle.id);
    const u = consumptionBy.get(vehicle.id);
    const distance = distances.get(vehicle.id) ?? {
      km: null,
      conflict: false,
      resets: [],
    };
    const used = u?.actual ?? "0.00";
    const efficiency = computeEfficiency(
      vehicle.powertrain,
      data.energy.get(vehicle.id) ?? [],
      distance.resets,
    );
    return {
      vehicleId: vehicle.id,
      name: vehicle.name,
      status: vehicle.status,
      cash: c?.actual ?? "0.00",
      consumption: used,
      estimated: u?.estimated ?? "0.00",
      unknownCount: (c?.unknownCount ?? 0) + (u?.unknownCount ?? 0),
      km: distance.km,
      kmConflict: distance.conflict,
      perKm: costPerKm(used, distance.km),
      perKmWithEstimate: costPerKm(
        addDecimal(used, u?.estimated ?? "0", MONEY_SCALE),
        distance.km,
      ),
      fuel: efficiency.fuel.average,
      electric: efficiency.electric.average,
    };
  });

  const years = new Set<string>([businessToday().slice(0, 4)]);
  const first = firstDateOf(data.entries);
  if (first) {
    for (
      let y = Number(first.slice(0, 4));
      y <= Number(businessToday().slice(0, 4));
      y += 1
    ) {
      years.add(String(y));
    }
  }

  return {
    basis: query.basis,
    periodLabel: label,
    year,
    month,
    vehicleId,
    years: [...years].sort().reverse(),
    vehicles: data.vehicles,
    report,
    otherBasisTotal: other.totals.actual,
    comparison,
    trendGranularity: granularity,
    truncated: data.truncated,
  };
}

/** Rows of the chosen basis and period, for the CSV export (same ACL as the page). */
export async function getCostExportForUser(
  viewer: Viewer,
  query: {
    basis: CostBasis;
    year: string | null;
    month: string | null;
    vehicleId: string | null;
  },
) {
  const data = await loadCostData(viewer);
  const vehicleId =
    query.vehicleId &&
    data.vehicles.some((vehicle) => vehicle.id === query.vehicleId)
      ? query.vehicleId
      : null;
  const year = query.year ?? businessToday().slice(0, 4);
  const month = year === "all" ? null : query.month;
  const { period, label } = periodOf(year, month, firstDateOf(data.entries));
  const report = buildCostReport(
    filterEntries(data.entries, vehicleId),
    query.basis,
    period,
  );
  const names = new Map(
    data.vehicles.map((vehicle) => [vehicle.id, vehicle.name]),
  );
  return { report, label, vehicleId, names, period };
}
