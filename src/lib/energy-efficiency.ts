/**
 * Energy consumption from fuel and charging records (M10). Pure, computed
 * on read, never stored. A figure is only given for an interval whose data
 * is complete; otherwise the interval says why it cannot be computed.
 *
 * - Fuel: full-to-full. Between two full fills every fill needs a known
 *   quantity and a full / partial mark, both ends need a known odometer.
 * - Electric (battery electric only): between two charges that end at the
 *   same state of charge; grid energy and battery energy are kept apart.
 * - Plug-in and range-extended hybrids: an interval with charging in it is
 *   not split into fuel and electricity, so neither figure is given.
 */

import { QUANTITY_SCALE, fromUnits, toUnits } from "./inventory-math";
import type { VehiclePowertrain } from "./vehicle-types";

export type EfficiencyRecord = {
  id: string;
  type: "FUEL" | "CHARGING";
  occurredAt: string;
  createdAt: string;
  odometerKm: string | null;
  /** Litres for fuel, grid kWh for charging. */
  quantity: string | null;
  isFullTank: boolean | null;
  endSoc: number | null;
  batteryKwh: string | null;
  qtyEstimated: boolean;
};

export type IntervalProblem =
  | "ODOMETER_MISSING"
  | "ODOMETER_NOT_INCREASING"
  | "QUANTITY_MISSING"
  | "FULL_TANK_UNKNOWN"
  | "ODOMETER_RESET"
  | "MIXED_ENERGY";

export const INTERVAL_PROBLEM_LABELS: Record<IntervalProblem, string> = {
  ODOMETER_MISSING: "区间两端缺少里程",
  ODOMETER_NOT_INCREASING: "后一次里程没有增加",
  QUANTITY_MISSING: "区间内有记录缺少数量",
  FULL_TANK_UNKNOWN: "区间内有加油没标注是否加满",
  ODOMETER_RESET: "区间内换过里程表",
  MIXED_ENERGY: "区间内既加油又充电，油电无法拆分",
};

export type EfficiencyInterval = {
  fromId: string;
  toId: string;
  fromAt: string;
  toAt: string;
  km: string | null;
  /** Litres or grid kWh used over the interval. */
  amount: string | null;
  batteryAmount: string | null;
  /** Per 100 km, 2 decimals. */
  per100: string | null;
  batteryPer100: string | null;
  estimated: boolean;
  problem: IntervalProblem | null;
};

export type EfficiencyAverage = {
  km: string;
  amount: string;
  per100: string;
  estimated: boolean;
} | null;

export type EfficiencyResult = {
  fuel: {
    applies: boolean;
    intervals: EfficiencyInterval[];
    average: EfficiencyAverage;
  };
  electric: {
    applies: boolean;
    /** Why electric figures are not given for this powertrain, if so. */
    notApplicableReason: string | null;
    intervals: EfficiencyInterval[];
    average: EfficiencyAverage;
    batteryAverage: EfficiencyAverage;
  };
};

const ZERO = BigInt(0);
const KM_SCALE = 1;
const PER100_SCALE = 2;

function byTime(left: EfficiencyRecord, right: EfficiencyRecord): number {
  return (
    left.occurredAt.localeCompare(right.occurredAt) ||
    left.createdAt.localeCompare(right.createdAt) ||
    left.id.localeCompare(right.id)
  );
}

/** amount (3 decimals) per 100 km (1 decimal) -> 2 decimals, half up. */
function per100(amountUnits: bigint, kmUnits: bigint): string {
  // (amount/1000) * 100 / (km/10) = amountUnits / kmUnits; x100 for 2 decimals.
  const numerator = amountUnits * BigInt(100);
  const denominator = kmUnits;
  const value =
    (numerator * BigInt(2) + denominator) / (denominator * BigInt(2));
  return fromUnits(value, PER100_SCALE);
}

function hasResetBetween(
  resets: readonly string[],
  fromAt: string,
  toAt: string,
): boolean {
  return resets.some((reset) => reset > fromAt && reset <= toAt);
}

type IntervalInput = {
  start: EfficiencyRecord;
  segment: EfficiencyRecord[];
  resets: readonly string[];
  others: EfficiencyRecord[];
  checkFullTank: boolean;
  forbidOthers: boolean;
};

function buildInterval(input: IntervalInput): EfficiencyInterval {
  const { start, segment } = input;
  const end = segment.at(-1)!;
  const base: EfficiencyInterval = {
    fromId: start.id,
    toId: end.id,
    fromAt: start.occurredAt,
    toAt: end.occurredAt,
    km: null,
    amount: null,
    batteryAmount: null,
    per100: null,
    batteryPer100: null,
    estimated: segment.some((record) => record.qtyEstimated),
    problem: null,
  };
  const fail = (problem: IntervalProblem) => ({ ...base, problem });

  if (start.odometerKm === null || end.odometerKm === null) {
    return fail("ODOMETER_MISSING");
  }
  // A replaced meter makes the difference meaningless, so check it first.
  if (hasResetBetween(input.resets, start.occurredAt, end.occurredAt)) {
    return fail("ODOMETER_RESET");
  }
  const km =
    toUnits(end.odometerKm, KM_SCALE) - toUnits(start.odometerKm, KM_SCALE);
  if (km <= ZERO) return fail("ODOMETER_NOT_INCREASING");
  if (
    input.forbidOthers &&
    input.others.some(
      (other) =>
        other.occurredAt > start.occurredAt &&
        other.occurredAt <= end.occurredAt,
    )
  ) {
    return fail("MIXED_ENERGY");
  }
  if (
    input.checkFullTank &&
    segment.some((record) => record.isFullTank === null)
  ) {
    return fail("FULL_TANK_UNKNOWN");
  }
  if (segment.some((record) => record.quantity === null)) {
    return fail("QUANTITY_MISSING");
  }

  const amount = segment.reduce(
    (sum, record) => sum + toUnits(record.quantity!, QUANTITY_SCALE),
    ZERO,
  );
  const battery = segment.every((record) => record.batteryKwh !== null)
    ? segment.reduce(
        (sum, record) => sum + toUnits(record.batteryKwh!, QUANTITY_SCALE),
        ZERO,
      )
    : null;

  return {
    ...base,
    km: fromUnits(km, KM_SCALE),
    amount: fromUnits(amount, QUANTITY_SCALE),
    per100: per100(amount, km),
    batteryAmount: battery === null ? null : fromUnits(battery, QUANTITY_SCALE),
    batteryPer100: battery === null ? null : per100(battery, km),
  };
}

function average(
  intervals: readonly EfficiencyInterval[],
  pick: (interval: EfficiencyInterval) => string | null,
): EfficiencyAverage {
  let km = ZERO;
  let amount = ZERO;
  let estimated = false;
  for (const interval of intervals) {
    const value = pick(interval);
    if (interval.problem || interval.km === null || value === null) continue;
    km += toUnits(interval.km, KM_SCALE);
    amount += toUnits(value, QUANTITY_SCALE);
    estimated ||= interval.estimated;
  }
  if (km === ZERO) return null;
  return {
    km: fromUnits(km, KM_SCALE),
    amount: fromUnits(amount, QUANTITY_SCALE),
    per100: per100(amount, km),
    estimated,
  };
}

const FUEL_POWERTRAINS: readonly VehiclePowertrain[] = [
  "GASOLINE",
  "DIESEL",
  "HYBRID",
  "PLUG_IN_HYBRID",
  "RANGE_EXTENDED",
];
const PLUG_IN: readonly VehiclePowertrain[] = [
  "PLUG_IN_HYBRID",
  "RANGE_EXTENDED",
];

/**
 * @param resets ISO instants where a new odometer segment starts (meter replaced).
 */
export function computeEfficiency(
  powertrain: VehiclePowertrain,
  records: readonly EfficiencyRecord[],
  resets: readonly string[] = [],
): EfficiencyResult {
  const sorted = [...records].sort(byTime);
  const fuel = sorted.filter((record) => record.type === "FUEL");
  const charging = sorted.filter((record) => record.type === "CHARGING");
  const plugIn = PLUG_IN.includes(powertrain);

  const fuelIntervals: EfficiencyInterval[] = [];
  if (FUEL_POWERTRAINS.includes(powertrain)) {
    let start: EfficiencyRecord | null = null;
    let segment: EfficiencyRecord[] = [];
    for (const record of fuel) {
      if (start) segment.push(record);
      if (record.isFullTank !== true) continue;
      if (start) {
        fuelIntervals.push(
          buildInterval({
            start,
            segment,
            resets,
            others: charging,
            checkFullTank: true,
            forbidOthers: plugIn,
          }),
        );
      }
      start = record;
      segment = [];
    }
  }

  const electricIntervals: EfficiencyInterval[] = [];
  const electricApplies = powertrain === "BATTERY_ELECTRIC";
  if (electricApplies) {
    // An interval runs from a charge to the next one that ends at the same
    // SOC (the battery holds the same energy at both ends). Intervals do not
    // overlap: after one closes, the search restarts from its end.
    let candidates: EfficiencyRecord[] = [];
    let index = 0;
    const position = new Map(charging.map((record, i) => [record.id, i]));
    for (const record of charging) {
      const match =
        record.endSoc === null
          ? undefined
          : candidates.find((candidate) => candidate.endSoc === record.endSoc);
      if (match) {
        electricIntervals.push(
          buildInterval({
            start: match,
            segment: charging.slice(position.get(match.id)! + 1, index + 1),
            resets,
            others: fuel,
            checkFullTank: false,
            forbidOthers: false,
          }),
        );
        candidates = [record];
      } else if (record.endSoc !== null) {
        candidates.push(record);
      }
      index += 1;
    }
  }

  return {
    fuel: {
      applies: FUEL_POWERTRAINS.includes(powertrain),
      intervals: fuelIntervals,
      average: average(fuelIntervals, (interval) => interval.amount),
    },
    electric: {
      applies: electricApplies,
      notApplicableReason: plugIn
        ? "插电混动 / 增程车型的充电电量和行驶里程无法与油耗拆分，不单独计算电耗"
        : electricApplies
          ? null
          : "该动力类型不计算电耗",
      intervals: electricIntervals,
      average: average(electricIntervals, (interval) => interval.amount),
      batteryAverage: average(
        electricIntervals,
        (interval) => interval.batteryAmount,
      ),
    },
  };
}

// ------------------------------------------------------------------ distance

export type DistanceReading = {
  observedAt: string;
  odometerKm: string;
  segment: number;
  conflict: boolean;
};

export type DrivenDistance = {
  km: string | null;
  /** A pair was skipped because of an unresolved rollback. */
  skippedConflict: boolean;
};

/**
 * Distance driven in [from, toExclusive) from the unified odometer timeline
 * (sorted by time): the readings inside the period plus the last reading
 * before it, summed per odometer segment. Unresolved rollbacks are skipped.
 * Fewer than two usable readings -> unknown, never 0.
 */
export function drivenDistance(
  readings: readonly DistanceReading[],
  from: string | null,
  toExclusive: string | null,
): DrivenDistance {
  const before = from
    ? readings.filter((reading) => reading.observedAt < from).at(-1)
    : undefined;
  const inside = readings.filter(
    (reading) =>
      (!from || reading.observedAt >= from) &&
      (!toExclusive || reading.observedAt < toExclusive),
  );
  const sequence = before ? [before, ...inside] : inside;
  let total = ZERO;
  let pairs = 0;
  let skippedConflict = false;

  for (let index = 1; index < sequence.length; index += 1) {
    const previous = sequence[index - 1]!;
    const current = sequence[index]!;
    if (previous.segment !== current.segment) continue;
    if (previous.conflict || current.conflict) {
      skippedConflict = true;
      continue;
    }
    const delta =
      toUnits(current.odometerKm, KM_SCALE) -
      toUnits(previous.odometerKm, KM_SCALE);
    if (delta < ZERO) continue;
    total += delta;
    pairs += 1;
  }

  return {
    km: pairs === 0 ? null : fromUnits(total, KM_SCALE),
    skippedConflict,
  };
}
