/**
 * Deterministic maintenance plan engine. Pure: no database, no clock. The same
 * rule version, events, CBS readings, odometer and "today" always give the
 * same plan, so corrections and back-filled history are replayed simply by
 * computing again.
 */
import {
  addMonths,
  compareBusinessDates,
  daysBetween,
  type BusinessDate,
} from "@/lib/business-date";
import {
  DUE_SOON_DAYS,
  DUE_SOON_KM,
  type DirectionStatus,
  type MaintenanceActionName,
  type MaintenanceDatePrecisionName,
  type MaintenanceEventKindName,
  type MaintenancePlanDto,
  type MaintenanceRuleKindName,
  type MileageUnavailableReason,
  type PlanStatus,
} from "@/lib/maintenance-types";
import { odometerToTenths } from "@/lib/odometer-timeline";

export type PlanRuleInput = {
  itemName: string;
  action: MaintenanceActionName;
  kind: MaintenanceRuleKindName;
  firstIntervalKm: number | null;
  firstIntervalMonths: number | null;
  intervalKm: number | null;
  intervalMonths: number | null;
  isActive: boolean;
};

export type PlanEventInput = {
  id: string;
  kind: MaintenanceEventKindName;
  /** Normalised to the first day of the precision range; null when unknown. */
  performedOn: BusinessDate | null;
  datePrecision: MaintenanceDatePrecisionName;
  odometerKm: string | null;
  createdAt: string;
};

export type PlanCbsInput = {
  id: string;
  observedOn: BusinessDate;
  dueOn: BusinessDate | null;
  remainingKm: number | null;
  odometerKm: string | null;
  createdAt: string;
};

export type PlanOdometerInput = {
  /** Latest valid reading from the unified timeline, or null. */
  currentKm: string | null;
  hasConflict: boolean;
  /** Business dates on which a meter replacement started a new segment. */
  resetDates: BusinessDate[];
};

/** Which completed work resets a rule of each action. */
export const RESETTING_KINDS: Record<
  MaintenanceActionName,
  readonly MaintenanceEventKindName[]
> = {
  REPLACE: ["REPLACE"],
  INSPECT: ["INSPECT", "REPLACE"],
  TOP_UP: ["TOP_UP", "REPLACE"],
  OTHER: ["OTHER"],
};

const STATUS_RANK: Record<DirectionStatus, number> = {
  OVERDUE: 2,
  DUE_SOON: 1,
  OK: 0,
};

function compareDated(left: PlanEventInput, right: PlanEventInput): number {
  const byDate = compareBusinessDates(left.performedOn!, right.performedOn!);

  if (byDate !== 0) {
    return byDate;
  }

  if (left.odometerKm !== null && right.odometerKm !== null) {
    const byKm =
      odometerToTenths(left.odometerKm) - odometerToTenths(right.odometerKm);

    if (byKm !== 0) {
      return byKm;
    }
  }

  return left.createdAt < right.createdAt
    ? -1
    : left.createdAt > right.createdAt
      ? 1
      : 0;
}

/**
 * The most recent event. Dated events are ordered by (date, km, entry time).
 * An undated event is only later than the latest dated one when both have a
 * mileage and the undated mileage is strictly higher.
 */
export function latestEvent(
  events: readonly PlanEventInput[],
): PlanEventInput | null {
  const dated = events
    .filter((event) => event.performedOn !== null)
    .sort(compareDated);
  const undated = events
    .filter((event) => event.performedOn === null)
    .sort((left, right) => {
      const leftKm =
        left.odometerKm === null ? -1 : odometerToTenths(left.odometerKm);
      const rightKm =
        right.odometerKm === null ? -1 : odometerToTenths(right.odometerKm);
      return leftKm - rightKm || (left.createdAt < right.createdAt ? -1 : 1);
    });
  const lastDated = dated.at(-1) ?? null;
  const lastUndated = undated.at(-1) ?? null;

  if (!lastDated) {
    return lastUndated;
  }

  if (
    lastUndated &&
    lastUndated.odometerKm !== null &&
    lastDated.odometerKm !== null &&
    odometerToTenths(lastUndated.odometerKm) >
      odometerToTenths(lastDated.odometerKm)
  ) {
    return lastUndated;
  }

  return lastDated;
}

function dateStatus(daysRemaining: number): DirectionStatus {
  return daysRemaining <= 0
    ? "OVERDUE"
    : daysRemaining <= DUE_SOON_DAYS
      ? "DUE_SOON"
      : "OK";
}

function kmStatus(
  remainingTenths: number,
  intervalKm: number | null,
): DirectionStatus {
  const soon =
    Math.min(
      DUE_SOON_KM,
      intervalKm === null ? DUE_SOON_KM : intervalKm * 0.1,
    ) * 10;
  return remainingTenths <= 0
    ? "OVERDUE"
    : remainingTenths <= soon
      ? "DUE_SOON"
      : "OK";
}

function tenthsToKm(tenths: number): string {
  const sign = tenths < 0 ? "-" : "";
  const abs = Math.abs(tenths);
  const whole = Math.floor(abs / 10);
  const fraction = abs % 10;
  return `${sign}${whole}${fraction ? `.${fraction}` : ""}`;
}

function emptyPlan(status: PlanStatus): MaintenancePlanDto {
  return {
    status,
    basis: null,
    baseline: null,
    cbsReadingId: null,
    dueDate: null,
    dueDateEstimated: false,
    daysRemaining: null,
    dateStatus: null,
    dateUnavailable: null,
    dueKm: null,
    kmRemaining: null,
    kmStatus: null,
    kmUnavailable: null,
    firstTrigger: null,
  };
}

function mileageUnavailable(
  odometer: PlanOdometerInput,
  baselineKm: string | null,
  baselineDate: BusinessDate | null,
): MileageUnavailableReason | null {
  if (baselineKm === null) return "NO_BASELINE_KM";
  if (odometer.currentKm === null) return "NO_CURRENT";
  if (odometer.hasConflict) return "ODOMETER_CONFLICT";

  const resetAfter = odometer.resetDates.some(
    (reset) =>
      baselineDate === null || compareBusinessDates(reset, baselineDate) >= 0,
  );

  return resetAfter ? "ODOMETER_RESET" : null;
}

/** Combines the two directions into a status and the first trigger. */
function finish(
  plan: MaintenancePlanDto,
  fractions: { date: number | null; km: number | null },
): MaintenancePlanDto {
  const directions: Array<{
    name: "DATE" | "MILEAGE";
    status: DirectionStatus;
    fraction: number;
  }> = [];

  if (plan.dateStatus && fractions.date !== null) {
    directions.push({
      name: "DATE",
      status: plan.dateStatus,
      fraction: fractions.date,
    });
  }

  if (plan.kmStatus && fractions.km !== null) {
    directions.push({
      name: "MILEAGE",
      status: plan.kmStatus,
      fraction: fractions.km,
    });
  }

  if (directions.length === 0) {
    return { ...plan, status: "INDETERMINATE" };
  }

  directions.sort(
    (left, right) =>
      STATUS_RANK[right.status] - STATUS_RANK[left.status] ||
      right.fraction - left.fraction ||
      (left.name === "DATE" ? -1 : 1),
  );

  return {
    ...plan,
    status: directions[0]!.status,
    firstTrigger: directions[0]!.name,
  };
}

export function computeMaintenancePlan(input: {
  rule: PlanRuleInput;
  events: readonly PlanEventInput[];
  cbsReadings: readonly PlanCbsInput[];
  odometer: PlanOdometerInput;
  today: BusinessDate;
}): MaintenancePlanDto {
  const { rule, odometer, today } = input;
  const resetting = input.events.filter((event) =>
    RESETTING_KINDS[rule.action].includes(event.kind),
  );
  const lastReal = latestEvent(resetting);
  const toBaseline = (event: PlanEventInput) => ({
    eventId: event.id,
    kind: event.kind,
    performedOn: event.performedOn,
    datePrecision: event.datePrecision,
    odometerKm: event.odometerKm,
  });

  if (!rule.isActive) {
    return {
      ...emptyPlan("INACTIVE"),
      baseline: lastReal ? toBaseline(lastReal) : null,
    };
  }

  if (rule.kind === "CONDITION") {
    return {
      ...emptyPlan("CONDITION"),
      baseline: lastReal ? toBaseline(lastReal) : null,
    };
  }

  if (rule.kind === "CBS") {
    return computeCbs(input, lastReal ? toBaseline(lastReal) : null, lastReal);
  }

  const baselineEvents = input.events.filter(
    (event) => event.kind === "BASELINE",
  );
  const baseline = lastReal ?? latestEvent(baselineEvents);

  if (!baseline) {
    return emptyPlan("NEEDS_BASELINE");
  }

  const useFirst = lastReal === null;
  const months =
    (useFirst ? rule.firstIntervalMonths : null) ?? rule.intervalMonths;
  const km = (useFirst ? rule.firstIntervalKm : null) ?? rule.intervalKm;
  const usedFirst =
    useFirst &&
    (rule.firstIntervalMonths !== null || rule.firstIntervalKm !== null);
  let plan: MaintenancePlanDto = {
    ...emptyPlan("INDETERMINATE"),
    basis: usedFirst ? "FIRST" : "REGULAR",
    baseline: toBaseline(baseline),
  };
  const fractions: { date: number | null; km: number | null } = {
    date: null,
    km: null,
  };

  if (months !== null) {
    if (baseline.performedOn === null) {
      plan.dateUnavailable = "UNKNOWN_DATE";
    } else {
      const dueDate = addMonths(baseline.performedOn, months);
      const daysRemaining = daysBetween(today, dueDate);
      const total = Math.max(1, daysBetween(baseline.performedOn, dueDate));
      plan = {
        ...plan,
        dueDate,
        dueDateEstimated: baseline.datePrecision !== "DAY",
        daysRemaining,
        dateStatus: dateStatus(daysRemaining),
      };
      fractions.date = (total - daysRemaining) / total;
    }
  }

  if (km !== null) {
    const reason = mileageUnavailable(
      odometer,
      baseline.odometerKm,
      baseline.performedOn,
    );

    if (baseline.odometerKm !== null) {
      plan.dueKm = tenthsToKm(odometerToTenths(baseline.odometerKm) + km * 10);
    }

    if (reason) {
      plan.kmUnavailable = reason;
    } else {
      const dueTenths = odometerToTenths(baseline.odometerKm!) + km * 10;
      const remaining = dueTenths - odometerToTenths(odometer.currentKm!);
      plan = {
        ...plan,
        kmRemaining: tenthsToKm(remaining),
        kmStatus: kmStatus(remaining, km),
      };
      fractions.km = (km * 10 - remaining) / (km * 10);
    }
  }

  return finish(plan, fractions);
}

function computeCbs(
  input: Parameters<typeof computeMaintenancePlan>[0],
  lastRealBaseline: MaintenancePlanDto["baseline"],
  lastReal: PlanEventInput | null,
): MaintenancePlanDto {
  const { odometer, today } = input;
  const reading = [...input.cbsReadings]
    .sort(
      (left, right) =>
        compareBusinessDates(left.observedOn, right.observedOn) ||
        (left.createdAt < right.createdAt ? -1 : 1),
    )
    .at(-1);

  if (!reading) {
    return {
      ...emptyPlan("NEEDS_BASELINE"),
      basis: "CBS",
      baseline: lastRealBaseline,
    };
  }

  const doneAfterReading =
    lastReal !== null &&
    lastReal.performedOn !== null &&
    (compareBusinessDates(lastReal.performedOn, reading.observedOn) > 0 ||
      (lastReal.performedOn === reading.observedOn &&
        lastReal.createdAt > reading.createdAt));

  const base: MaintenancePlanDto = {
    ...emptyPlan("INDETERMINATE"),
    basis: "CBS",
    baseline: lastRealBaseline,
    cbsReadingId: reading.id,
  };

  if (doneAfterReading) {
    return { ...base, status: "AWAITING_CBS" };
  }

  let plan = base;
  const fractions: { date: number | null; km: number | null } = {
    date: null,
    km: null,
  };

  if (reading.dueOn !== null) {
    const daysRemaining = daysBetween(today, reading.dueOn);
    const total = Math.max(1, daysBetween(reading.observedOn, reading.dueOn));
    plan = {
      ...plan,
      dueDate: reading.dueOn,
      daysRemaining,
      dateStatus: dateStatus(daysRemaining),
    };
    fractions.date = (total - daysRemaining) / total;
  }

  if (reading.remainingKm !== null) {
    const reason = mileageUnavailable(
      odometer,
      reading.odometerKm,
      reading.observedOn,
    );

    if (reading.odometerKm !== null) {
      plan.dueKm = tenthsToKm(
        odometerToTenths(reading.odometerKm) + reading.remainingKm * 10,
      );
    }

    if (reason) {
      plan.kmUnavailable = reason;
    } else {
      const due =
        odometerToTenths(reading.odometerKm!) + reading.remainingKm * 10;
      const remaining = due - odometerToTenths(odometer.currentKm!);
      const total = Math.max(10, reading.remainingKm * 10);
      plan = {
        ...plan,
        kmRemaining: tenthsToKm(remaining),
        kmStatus: kmStatus(remaining, null),
      };
      fractions.km = (total - remaining) / total;
    }
  }

  return finish(plan, fractions);
}

export function normalizeRuleName(name: string): string {
  return name.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

/**
 * Two or more active rules for the same item and action conflict, whether or
 * not their intervals differ: either way they would give two due dates.
 * Returns the ids of every rule involved.
 */
export function detectRuleConflicts(
  rules: ReadonlyArray<{
    id: string;
    rule: Pick<PlanRuleInput, "itemName" | "action" | "isActive">;
  }>,
): Set<string> {
  const groups = new Map<string, string[]>();

  for (const entry of rules) {
    if (!entry.rule.isActive) continue;
    const key = `${normalizeRuleName(entry.rule.itemName)}|${entry.rule.action}`;
    groups.set(key, [...(groups.get(key) ?? []), entry.id]);
  }

  return new Set([...groups.values()].filter((ids) => ids.length > 1).flat());
}

const SORT_ORDER: Record<PlanStatus, number> = {
  OVERDUE: 0,
  DUE_SOON: 1,
  NEEDS_BASELINE: 2,
  INDETERMINATE: 2,
  AWAITING_CBS: 3,
  OK: 4,
  CONDITION: 5,
  INACTIVE: 6,
};

export function comparePlans(
  left: { plan: MaintenancePlanDto; itemName: string },
  right: { plan: MaintenancePlanDto; itemName: string },
): number {
  return (
    SORT_ORDER[left.plan.status] - SORT_ORDER[right.plan.status] ||
    (left.plan.daysRemaining ?? Number.MAX_SAFE_INTEGER) -
      (right.plan.daysRemaining ?? Number.MAX_SAFE_INTEGER) ||
    left.itemName.localeCompare(right.itemName, "zh-CN")
  );
}
