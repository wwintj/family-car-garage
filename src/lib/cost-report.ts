/**
 * Vehicle cost report (M10). Pure: the server turns records into cost
 * entries, this file adds them up for one basis.
 *
 * - CASH: money paid, on the payment / refund date. Stock issued from the
 *   household inventory is not cash (it was paid when purchased).
 * - CONSUMPTION: cost used up by a vehicle, on the day it happened, with
 *   insurance-like costs spread evenly over their coverage days. Purchases
 *   are not consumption; issued stock is.
 *
 * Amounts are exact (BigInt cents). Unknown amounts are counted, never 0.
 * Estimated amounts (e.g. home charging priced from a tariff) are kept
 * apart from actual ones.
 */

import { addDays, daysBetween, type BusinessDate } from "./business-date";
import { MONEY_SCALE, fromUnits, toUnits } from "./inventory-math";

export const COST_BASIS_LABELS = {
  CASH: "现金口径",
  CONSUMPTION: "消耗口径",
} as const;
export type CostBasis = keyof typeof COST_BASIS_LABELS;

export const COST_CATEGORY_LABELS = {
  FUEL: "加油",
  CHARGING: "充电",
  MAINTENANCE: "保养",
  REPAIR: "维修",
  MODIFICATION: "改装",
  PARTS_PURCHASE: "零件采购",
  STOCK_USE: "库存领用",
  STOCK_LOSS: "库存损耗",
  PACKAGE: "保养套餐",
  INSURANCE: "保险",
  PARKING: "停车",
  TOLL: "通行费",
  CAR_WASH: "洗车美容",
  INSPECTION: "年检",
  TAX_FEE: "税费",
  FINE: "罚款",
  ACCESSORY: "用品",
  OTHER: "其他",
} as const;
export type CostCategory = keyof typeof COST_CATEGORY_LABELS;
export const COST_CATEGORIES = Object.keys(
  COST_CATEGORY_LABELS,
) as CostCategory[];

export const COST_SOURCE_LABELS = {
  ENERGY: "能源记录",
  SERVICE: "维修保养记录",
  PURCHASE: "零件采购",
  REFUND: "退货退款",
  STOCK: "库存流水",
  PACKAGE: "保养套餐",
  EXPENSE: "其他费用",
} as const;
export type CostSource = keyof typeof COST_SOURCE_LABELS;

export type CostEntry = {
  id: string;
  source: CostSource;
  category: CostCategory;
  /** null: household cost not assigned to a vehicle. */
  vehicleId: string | null;
  title: string;
  href: string | null;
  estimated: boolean;
  /** Cash basis: paid (negative for refunds) on a date. null = not cash. */
  cash: { date: BusinessDate; amount: string | null } | null;
  /** Consumption basis, spread evenly over [start, end]. null = not consumption. */
  consumption: {
    start: BusinessDate;
    end: BusinessDate;
    amount: string | null;
  } | null;
};

export type CostPeriod = {
  /** Inclusive; null = from the beginning. */
  from: BusinessDate | null;
  /** Inclusive; null = to the end. */
  to: BusinessDate | null;
};

export type CostTotals = {
  actual: string;
  estimated: string;
  unknownCount: number;
};

export type CostRow = {
  entryId: string;
  date: BusinessDate;
  /** Last day for a spread entry (same as date otherwise). */
  endDate: BusinessDate;
  vehicleId: string | null;
  category: CostCategory;
  source: CostSource;
  title: string;
  href: string | null;
  /** Portion inside the period; null when unknown. */
  amount: string | null;
  /** Whole amount when only part of a spread entry is in the period. */
  fullAmount: string | null;
  estimated: boolean;
};

export type CostReport = {
  basis: CostBasis;
  totals: CostTotals;
  byCategory: (CostTotals & { category: CostCategory })[];
  byVehicle: (CostTotals & { vehicleId: string | null })[];
  trend: (CostTotals & { key: string })[];
  rows: CostRow[];
};

const ZERO = BigInt(0);

type Slice = {
  start: BusinessDate;
  end: BusinessDate;
  units: bigint | null;
};

function sliceOf(entry: CostEntry, basis: CostBasis): Slice | null {
  if (basis === "CASH") {
    if (!entry.cash) return null;
    return {
      start: entry.cash.date,
      end: entry.cash.date,
      units:
        entry.cash.amount === null
          ? null
          : toUnits(entry.cash.amount, MONEY_SCALE),
    };
  }
  if (!entry.consumption) return null;
  const { start, end, amount } = entry.consumption;
  return {
    start,
    end: end < start ? start : end,
    units: amount === null ? null : toUnits(amount, MONEY_SCALE),
  };
}

/**
 * Exact part of `units` spread evenly over [start, end] (one share per day,
 * the remainder cents on the first days) that falls in [from, to].
 */
export function spreadPortion(
  units: bigint,
  start: BusinessDate,
  end: BusinessDate,
  from: BusinessDate | null,
  to: BusinessDate | null,
): bigint {
  const days = daysBetween(start, end) + 1;
  const firstDay = from && from > start ? daysBetween(start, from) : 0;
  const lastDay = to && to < end ? daysBetween(start, to) : days - 1;
  if (lastDay < firstDay) return ZERO;
  const count = BigInt(lastDay - firstDay + 1);
  const negative = units < ZERO;
  const magnitude = negative ? -units : units;
  const base = magnitude / BigInt(days);
  const remainder = Number(magnitude % BigInt(days));
  const extra = Math.max(0, Math.min(lastDay, remainder - 1) - firstDay + 1);
  const result = base * count + BigInt(extra);
  return negative ? -result : result;
}

function overlaps(slice: Slice, period: CostPeriod): boolean {
  return (
    (!period.from || slice.end >= period.from) &&
    (!period.to || slice.start <= period.to)
  );
}

type Bucket = { actual: bigint; estimated: bigint; unknownCount: number };
const emptyBucket = (): Bucket => ({
  actual: ZERO,
  estimated: ZERO,
  unknownCount: 0,
});

function add(bucket: Bucket, units: bigint | null, estimated: boolean) {
  if (units === null) bucket.unknownCount += 1;
  else if (estimated) bucket.estimated += units;
  else bucket.actual += units;
}

function totalsOf(bucket: Bucket): CostTotals {
  return {
    actual: fromUnits(bucket.actual, MONEY_SCALE),
    estimated: fromUnits(bucket.estimated, MONEY_SCALE),
    unknownCount: bucket.unknownCount,
  };
}

/** Month keys ("2026-01" ...) or year keys covering the period. */
export function trendKeys(
  period: CostPeriod,
  granularity: "month" | "year",
): { key: string; from: BusinessDate; to: BusinessDate }[] {
  if (!period.from || !period.to) return [];
  const keys: { key: string; from: BusinessDate; to: BusinessDate }[] = [];
  let year = Number(period.from.slice(0, 4));
  let month = granularity === "month" ? Number(period.from.slice(5, 7)) : 1;
  const pad = (value: number) => String(value).padStart(2, "0");
  for (let guard = 0; guard < 600; guard += 1) {
    const from =
      granularity === "month" ? `${year}-${pad(month)}-01` : `${year}-01-01`;
    if (from > period.to) break;
    const next =
      granularity === "month"
        ? month === 12
          ? `${year + 1}-01-01`
          : `${year}-${pad(month + 1)}-01`
        : `${year + 1}-01-01`;
    const to = addDays(next, -1);
    keys.push({
      key: granularity === "month" ? `${year}-${pad(month)}` : `${year}`,
      from: from < period.from ? period.from : from,
      to: to > period.to ? period.to : to,
    });
    if (granularity === "month") {
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    } else {
      year += 1;
    }
  }
  return keys;
}

export function buildCostReport(
  entries: readonly CostEntry[],
  basis: CostBasis,
  period: CostPeriod,
  granularity: "month" | "year" = "month",
): CostReport {
  const totals = emptyBucket();
  const categories = new Map<CostCategory, Bucket>();
  const vehicles = new Map<string | null, Bucket>();
  const buckets = trendKeys(period, granularity).map((key) => ({
    ...key,
    bucket: emptyBucket(),
  }));
  const rows: CostRow[] = [];

  for (const entry of entries) {
    const slice = sliceOf(entry, basis);
    if (!slice || !overlaps(slice, period)) continue;
    const portion =
      slice.units === null
        ? null
        : spreadPortion(
            slice.units,
            slice.start,
            slice.end,
            period.from,
            period.to,
          );

    add(totals, portion, entry.estimated);
    if (!categories.has(entry.category)) {
      categories.set(entry.category, emptyBucket());
    }
    add(categories.get(entry.category)!, portion, entry.estimated);
    if (!vehicles.has(entry.vehicleId)) {
      vehicles.set(entry.vehicleId, emptyBucket());
    }
    add(vehicles.get(entry.vehicleId)!, portion, entry.estimated);

    for (const { from, to, bucket } of buckets) {
      if (slice.end < from || slice.start > to) continue;
      add(
        bucket,
        slice.units === null
          ? null
          : spreadPortion(slice.units, slice.start, slice.end, from, to),
        entry.estimated,
      );
    }

    const spread = slice.start !== slice.end;
    rows.push({
      entryId: entry.id,
      date: slice.start,
      endDate: slice.end,
      vehicleId: entry.vehicleId,
      category: entry.category,
      source: entry.source,
      title: entry.title,
      href: entry.href,
      amount: portion === null ? null : fromUnits(portion, MONEY_SCALE),
      fullAmount:
        spread && slice.units !== null
          ? fromUnits(slice.units, MONEY_SCALE)
          : null,
      estimated: entry.estimated,
    });
  }

  rows.sort(
    (left, right) =>
      right.date.localeCompare(left.date) ||
      left.entryId.localeCompare(right.entryId),
  );

  return {
    basis,
    totals: totalsOf(totals),
    byCategory: COST_CATEGORIES.filter((category) =>
      categories.has(category),
    ).map((category) => ({
      category,
      ...totalsOf(categories.get(category)!),
    })),
    byVehicle: [...vehicles.entries()].map(([vehicleId, bucket]) => ({
      vehicleId,
      ...totalsOf(bucket),
    })),
    trend: buckets.map(({ key, bucket }) => ({ key, ...totalsOf(bucket) })),
    rows,
  };
}

/** Cost per km, 2 decimals, half up; null when either side is unknown or 0 km. */
export function costPerKm(amount: string, km: string | null): string | null {
  if (km === null) return null;
  const kmTenths = toUnits(km, 1);
  if (kmTenths <= ZERO) return null;
  // (cents / 100) / (tenths / 10) yuan per km = cents * 10 / tenths cents.
  const cents = toUnits(amount, MONEY_SCALE);
  const negative = cents < ZERO;
  const magnitude = (negative ? -cents : cents) * BigInt(10);
  const value = (magnitude * BigInt(2) + kmTenths) / (kmTenths * BigInt(2));
  return fromUnits(negative ? -value : value, MONEY_SCALE);
}

// ------------------------------------------------------------------ CSV

/** Cells starting like a formula are prefixed so spreadsheets show text. */
export function csvCell(value: string | number | null): string {
  if (value === null) return "";
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) {
    text = `'${text}`;
  }
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(rows: readonly (readonly (string | number | null)[])[]) {
  return (
    "﻿" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n"
  );
}

/** "¥1,234.50"; null → "未知". Safe for server and client components. */
export function formatYuan(value: string | null): string {
  if (value === null) return "未知";
  const negative = value.startsWith("-");
  const [whole = "0", fraction = "00"] = (
    negative ? value.slice(1) : value
  ).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}¥${grouped}.${fraction.padEnd(2, "0").slice(0, 2)}`;
}
