/**
 * Electricity tariffs and home-charging cost estimates (M10). Pure and
 * exact: kWh on 3 decimals, prices on 4, money on 2, all as scaled BigInt.
 * Time-of-use bands use business local time (Asia/Shanghai, UTC+8).
 */

import { BUSINESS_UTC_OFFSET_MINUTES } from "./business-time";
import {
  COST_SCALE,
  MONEY_SCALE,
  QUANTITY_SCALE,
  fromUnits,
  toUnits,
} from "./inventory-math";

export const TARIFF_KIND_LABELS = {
  FIXED: "固定电价",
  TIME_OF_USE: "峰谷分时",
} as const;
export type TariffKindName = keyof typeof TARIFF_KIND_LABELS;

export const MAX_TARIFF_BANDS = 8;
export const MINUTES_PER_DAY = 24 * 60;
/** Window estimates are limited to one week, like the duration field. */
export const MAX_WINDOW_MINUTES = 10_080;

export type TariffBand = {
  name: string;
  /** "HH:MM", inclusive. */
  start: string;
  /** "HH:MM" or "24:00", exclusive. End <= start means the band crosses midnight. */
  end: string;
  /** Price per kWh, up to 4 decimals. */
  price: string;
};

export type TariffRateDefinition =
  | { kind: "FIXED"; fixedPrice: string }
  | { kind: "TIME_OF_USE"; bands: TariffBand[] };

export type EstimateLine = {
  name: string;
  kwh: string;
  price: string;
  cost: string;
};

export type TariffEstimate = { lines: EstimateLine[]; total: string };

const ZERO = BigInt(0);
const TEN = BigInt(10);
const TIME_PATTERN = /^([01]\d|2[0-4]):([0-5]\d)$/;
const PRICE_PATTERN = /^\d{1,4}(\.\d{1,4})?$/;

/** "08:30" -> 510; "24:00" -> 1440; anything else -> null. */
export function timeToMinutes(value: string): number | null {
  const match = TIME_PATTERN.exec(value);
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes > MINUTES_PER_DAY ? null : minutes;
}

function bandMinutes(band: TariffBand): number[] {
  const start = timeToMinutes(band.start);
  const end = timeToMinutes(band.end);
  if (start === null || end === null || start === MINUTES_PER_DAY) return [];
  const result: number[] = [];
  const stop = end > start ? end : end + MINUTES_PER_DAY;
  for (let minute = start; minute < stop; minute += 1) {
    result.push(minute % MINUTES_PER_DAY);
  }
  return result;
}

/**
 * Problems with a set of time-of-use bands, in Chinese, empty when valid:
 * names unique, times well formed, together exactly one full day with no
 * overlap and no gap.
 */
export function validateBands(bands: readonly TariffBand[]): string[] {
  const issues: string[] = [];
  if (bands.length < 2) issues.push("峰谷分时至少需要 2 个时段");
  if (bands.length > MAX_TARIFF_BANDS) {
    issues.push(`最多 ${MAX_TARIFF_BANDS} 个时段`);
  }
  const names = new Set<string>();
  const owner = new Array<number>(MINUTES_PER_DAY).fill(-1);
  let overlap = false;

  bands.forEach((band, index) => {
    const label = `第 ${index + 1} 个时段`;
    const name = band.name.trim();
    if (!name) issues.push(`${label}：请填写名称`);
    else if (name.length > 20) issues.push(`${label}：名称不能超过 20 个字`);
    else if (names.has(name)) issues.push(`${label}：名称“${name}”重复`);
    names.add(name);
    if (!PRICE_PATTERN.test(band.price)) {
      issues.push(`${label}：单价格式不正确（最多 4 位小数）`);
    }
    const start = timeToMinutes(band.start);
    const end = timeToMinutes(band.end);
    if (start === null || end === null || start === MINUTES_PER_DAY) {
      issues.push(`${label}：时间格式应为 HH:MM`);
      return;
    }
    if (start === end || (start === 0 && end === MINUTES_PER_DAY)) {
      issues.push(`${label}：开始和结束不能相同（全天同价请用固定电价）`);
      return;
    }
    for (const minute of bandMinutes(band)) {
      if (owner[minute] !== -1) overlap = true;
      owner[minute] = index;
    }
  });

  if (overlap) issues.push("时段之间有重叠");
  if (!overlap && issues.length === 0 && owner.some((value) => value === -1)) {
    issues.push("时段没有覆盖全天 24 小时");
  }
  return issues;
}

/** Band index for each minute of the day (assumes valid bands). */
function minuteOwners(bands: readonly TariffBand[]): number[] {
  const owner = new Array<number>(MINUTES_PER_DAY).fill(0);
  bands.forEach((band, index) => {
    for (const minute of bandMinutes(band)) owner[minute] = index;
  });
  return owner;
}

/** Half-up division of a non-negative numerator. */
function divideHalfUp(numerator: bigint, denominator: bigint): bigint {
  return (numerator * BigInt(2) + denominator) / (denominator * BigInt(2));
}

function lineCost(kwhUnits: bigint, price: string): bigint {
  const product = kwhUnits * toUnits(price, COST_SCALE);
  return divideHalfUp(
    product,
    TEN ** BigInt(QUANTITY_SCALE + COST_SCALE - MONEY_SCALE),
  );
}

function finish(
  lines: { name: string; kwh: bigint; price: string }[],
): TariffEstimate {
  let total = ZERO;
  const result = lines.map((line) => {
    const cost = lineCost(line.kwh, line.price);
    total += cost;
    return {
      name: line.name,
      kwh: fromUnits(line.kwh, QUANTITY_SCALE),
      price: fromUnits(toUnits(line.price, COST_SCALE), COST_SCALE),
      cost: fromUnits(cost, MONEY_SCALE),
    };
  });
  return { lines: result, total: fromUnits(total, MONEY_SCALE) };
}

/**
 * Splits `total` units over weights proportionally, exactly: floors first,
 * then the largest remainders get one more unit (earlier index on ties).
 */
export function allocateByWeights(
  total: bigint,
  weights: readonly number[],
): bigint[] {
  const sum = weights.reduce((acc, weight) => acc + weight, 0);
  if (sum === 0) return weights.map(() => ZERO);
  const bigSum = BigInt(sum);
  const shares = weights.map((weight) => (total * BigInt(weight)) / bigSum);
  const remainders = weights.map((weight, index) => ({
    index,
    rest: (total * BigInt(weight)) % bigSum,
  }));
  let left = total - shares.reduce((acc, share) => acc + share, ZERO);
  remainders.sort((a, b) =>
    a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1,
  );
  for (const { index } of remainders) {
    if (left <= ZERO) break;
    shares[index] = shares[index]! + BigInt(1);
    left -= BigInt(1);
  }
  return shares;
}

/** Fixed price: kWh x price. */
export function estimateFixed(
  fixedPrice: string,
  totalKwh: string,
): TariffEstimate {
  return finish([
    {
      name: TARIFF_KIND_LABELS.FIXED,
      kwh: toUnits(totalKwh, QUANTITY_SCALE),
      price: fixedPrice,
    },
  ]);
}

export type BandKwhInput = { name: string; kwh: string };

/** Time-of-use with the kWh of each band given; they must add up to the total. */
export function estimateByBands(
  bands: readonly TariffBand[],
  input: readonly BandKwhInput[],
  totalKwh: string,
): { ok: true; estimate: TariffEstimate } | { ok: false; issue: string } {
  const byName = new Map(bands.map((band) => [band.name.trim(), band]));
  const lines: { name: string; kwh: bigint; price: string }[] = [];
  let sum = ZERO;
  for (const entry of input) {
    const band = byName.get(entry.name.trim());
    if (!band) return { ok: false, issue: `没有名为“${entry.name}”的时段` };
    const kwh = toUnits(entry.kwh, QUANTITY_SCALE);
    if (kwh < ZERO) return { ok: false, issue: "时段电量不能为负数" };
    if (lines.some((line) => line.name === band.name.trim())) {
      return { ok: false, issue: `时段“${band.name}”重复` };
    }
    sum += kwh;
    lines.push({ name: band.name.trim(), kwh, price: band.price });
  }
  if (sum !== toUnits(totalKwh, QUANTITY_SCALE)) {
    return {
      ok: false,
      issue: `各时段电量合计 ${fromUnits(sum, QUANTITY_SCALE)} kWh，与本次电量 ${fromUnits(
        toUnits(totalKwh, QUANTITY_SCALE),
        QUANTITY_SCALE,
      )} kWh 不一致`,
    };
  }
  return { ok: true, estimate: finish(lines) };
}

/** Minute of the business day for an instant. */
export function businessMinuteOfDay(instant: Date): number {
  const minutes =
    Math.floor(instant.getTime() / 60_000) + BUSINESS_UTC_OFFSET_MINUTES;
  return ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

/**
 * Time-of-use from a charging window: starts at `startAt`, lasts
 * `durationMinutes`, constant power assumed. kWh are split by minutes per
 * band (exactly), then priced per band.
 */
export function estimateByWindow(
  bands: readonly TariffBand[],
  startAt: Date,
  durationMinutes: number,
  totalKwh: string,
): TariffEstimate {
  const owner = minuteOwners(bands);
  const minutesPerBand = bands.map(() => 0);
  const first = businessMinuteOfDay(startAt);
  for (let offset = 0; offset < durationMinutes; offset += 1) {
    const band = owner[(first + offset) % MINUTES_PER_DAY]!;
    minutesPerBand[band] = minutesPerBand[band]! + 1;
  }
  const kwh = allocateByWeights(
    toUnits(totalKwh, QUANTITY_SCALE),
    minutesPerBand,
  );
  return finish(
    bands
      .map((band, index) => ({
        name: band.name.trim(),
        kwh: kwh[index]!,
        price: band.price,
        minutes: minutesPerBand[index]!,
      }))
      .filter((line) => line.minutes > 0),
  );
}

/**
 * The rate that applies on a business date: the latest effective date not
 * after it; several rows on the same date -> the last one entered.
 */
export function pickRate<
  T extends { effectiveFrom: string; createdAt: string; id: string },
>(rates: readonly T[], date: string): T | null {
  let best: T | null = null;
  for (const rate of rates) {
    if (rate.effectiveFrom > date) continue;
    if (
      !best ||
      rate.effectiveFrom > best.effectiveFrom ||
      (rate.effectiveFrom === best.effectiveFrom &&
        (rate.createdAt > best.createdAt ||
          (rate.createdAt === best.createdAt && rate.id > best.id)))
    ) {
      best = rate;
    }
  }
  return best;
}

/** Reads stored bands JSON defensively. */
export function readBands(value: unknown): TariffBand[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): TariffBand[] => {
    if (!entry || typeof entry !== "object") return [];
    const record = entry as Record<string, unknown>;
    const text = (key: string) =>
      typeof record[key] === "string" ? (record[key] as string) : null;
    const name = text("name");
    const start = text("start");
    const end = text("end");
    const price = text("price");
    return name && start && end && price ? [{ name, start, end, price }] : [];
  });
}

/** Reads a stored estimate breakdown defensively. */
export function readBreakdown(value: unknown): EstimateLine[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): EstimateLine[] => {
    if (!entry || typeof entry !== "object") return [];
    const record = entry as Record<string, unknown>;
    const fields = ["name", "kwh", "price", "cost"] as const;
    if (!fields.every((key) => typeof record[key] === "string")) return [];
    return [
      {
        name: record.name as string,
        kwh: record.kwh as string,
        price: record.price as string,
        cost: record.cost as string,
      },
    ];
  });
}

/** "06:00-22:00 峰 0.6170 元" style text for a band. */
export function bandText(band: TariffBand): string {
  return `${band.name} ${band.start}–${band.end} ¥${band.price}/kWh`;
}
