/**
 * Deterministic odometer timeline.
 *
 * Readings from manual observations and from business records are merged and
 * ordered by when they were observed (not when they were entered). Within one
 * odometer segment (a meter replacement starts a new one), a reading that is
 * lower than the reading right before it is a rollback. Both readings of an
 * unexplained rollback are marked as conflicts because we cannot tell which
 * one is wrong, unless the pair was explicitly confirmed. Confirmations are
 * directional, so confirming one drop never hides a different, later drop.
 * The current odometer is the latest reading in time, never the maximum value.
 */

export const ODOMETER_SOURCES = [
  "MANUAL",
  "ENERGY_RECORD",
  "SERVICE_RECORD",
] as const;
export type OdometerSource = (typeof ODOMETER_SOURCES)[number];

export type OdometerReadingInput = {
  /** Unique within the timeline, e.g. "observation:<id>". */
  id: string;
  source: OdometerSource;
  /** ISO timestamp of when the reading was taken. */
  observedAt: string;
  /** Decimal string with at most one decimal place. */
  odometerKm: string;
  /** ISO timestamp of when the reading was entered; used as a tie-breaker. */
  createdAt: string;
  isOdometerReset?: boolean;
  /** Confirmed: this reading is really lower than the reading before it. */
  confirmedBelowPrevious?: boolean;
  /** Confirmed: this reading is really higher than the reading after it. */
  confirmedAboveNext?: boolean;
};

export type OdometerReadingStatus = "OK" | "CONFLICT" | "CONFIRMED_ROLLBACK";

export type OdometerTimelineEntry = OdometerReadingInput & {
  segment: number;
  startsSegment: boolean;
  status: OdometerReadingStatus;
};

export type OdometerTimeline = {
  entries: OdometerTimelineEntry[];
  current: OdometerTimelineEntry | null;
  conflictCount: number;
};

const SOURCE_ORDER: Record<OdometerSource, number> = {
  MANUAL: 0,
  ENERGY_RECORD: 1,
  SERVICE_RECORD: 2,
};

const ODOMETER_PATTERN = /^(\d{1,9})(?:\.(\d))?$/;

/** Converts "12345.6" to 123456 tenths so comparisons avoid floating point. */
export function odometerToTenths(value: string): number {
  const match = ODOMETER_PATTERN.exec(value);

  if (!match) {
    throw new RangeError("Invalid odometer value");
  }

  return Number(match[1]) * 10 + Number(match[2] ?? "0");
}

function compareReadings(
  left: OdometerReadingInput,
  right: OdometerReadingInput,
): number {
  const byObservedAt =
    new Date(left.observedAt).getTime() - new Date(right.observedAt).getTime();

  if (byObservedAt !== 0) {
    return byObservedAt;
  }

  const bySource = SOURCE_ORDER[left.source] - SOURCE_ORDER[right.source];

  if (bySource !== 0) {
    return bySource;
  }

  const byCreatedAt =
    new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();

  if (byCreatedAt !== 0) {
    return byCreatedAt;
  }

  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

export function buildOdometerTimeline(
  readings: readonly OdometerReadingInput[],
): OdometerTimeline {
  const sorted = [...readings].sort(compareReadings);
  const entries: OdometerTimelineEntry[] = [];
  let segment = 0;

  for (const [index, reading] of sorted.entries()) {
    const startsSegment = index > 0 && reading.isOdometerReset === true;

    if (startsSegment) {
      segment += 1;
    }

    entries.push({ ...reading, segment, startsSegment, status: "OK" });
  }

  for (let index = 1; index < entries.length; index += 1) {
    const previous = entries[index - 1]!;
    const current = entries[index]!;

    if (previous.segment !== current.segment) {
      continue;
    }

    if (
      odometerToTenths(current.odometerKm) >=
      odometerToTenths(previous.odometerKm)
    ) {
      continue;
    }

    const acknowledged =
      current.confirmedBelowPrevious === true ||
      previous.confirmedAboveNext === true;
    const status: OdometerReadingStatus = acknowledged
      ? "CONFIRMED_ROLLBACK"
      : "CONFLICT";

    for (const entry of [previous, current]) {
      // A conflict found by another pair must not be hidden by an
      // acknowledged rollback.
      if (entry.status !== "CONFLICT") {
        entry.status = status;
      }
    }
  }

  return {
    entries,
    current: entries.at(-1) ?? null,
    conflictCount: entries.filter((entry) => entry.status === "CONFLICT")
      .length,
  };
}

export type OdometerRollbackCheck = {
  /** Earlier reading in the same segment that is higher than the candidate. */
  previous: OdometerTimelineEntry | null;
  /** Later reading in the same segment that is lower than the candidate. */
  next: OdometerTimelineEntry | null;
};

/**
 * Checks a new reading against the existing timeline before it is saved.
 * Returns the neighbouring readings it is inconsistent with, if any. A
 * neighbour whose acknowledgement points at the candidate's side (the reading
 * before confirmed it is higher than its next, or the reading after confirmed
 * it is lower than its previous) already covers the pair, matching
 * buildOdometerTimeline.
 */
export function checkOdometerRollback(
  existing: readonly OdometerReadingInput[],
  candidate: OdometerReadingInput,
): OdometerRollbackCheck {
  const timeline = buildOdometerTimeline([
    ...existing,
    { ...candidate, confirmedBelowPrevious: false, confirmedAboveNext: false },
  ]);
  const index = timeline.entries.findIndex(
    (entry) => entry.id === candidate.id,
  );
  const entry = timeline.entries[index]!;
  const before = timeline.entries[index - 1];
  const after = timeline.entries[index + 1];
  const value = odometerToTenths(entry.odometerKm);

  return {
    previous:
      before &&
      before.segment === entry.segment &&
      before.confirmedAboveNext !== true &&
      odometerToTenths(before.odometerKm) > value
        ? before
        : null,
    next:
      after &&
      after.segment === entry.segment &&
      after.confirmedBelowPrevious !== true &&
      odometerToTenths(after.odometerKm) < value
        ? after
        : null,
  };
}
