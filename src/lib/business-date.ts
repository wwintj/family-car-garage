import { BUSINESS_UTC_OFFSET_MINUTES } from "@/lib/business-time";

/**
 * Calendar dates ("YYYY-MM-DD") in the business time zone. All arithmetic
 * runs on UTC calendar fields, so the server's own time zone never matters.
 */

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type BusinessDate = string;

type Parts = { year: number; month: number; day: number };

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function toParts(value: BusinessDate): Parts {
  const match = DATE_PATTERN.exec(value);

  if (!match) {
    throw new RangeError("无效的日期");
  }

  const parts = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };

  if (
    parts.year < 1900 ||
    parts.year > 2999 ||
    parts.month < 1 ||
    parts.month > 12 ||
    parts.day < 1 ||
    parts.day > daysInMonth(parts.year, parts.month)
  ) {
    throw new RangeError("无效的日期");
  }

  return parts;
}

function fromParts({ year, month, day }: Parts): BusinessDate {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function isBusinessDate(value: string): boolean {
  try {
    toParts(value);
    return true;
  } catch {
    return false;
  }
}

/** Today's calendar date in Asia/Shanghai. */
export function businessToday(now: Date = new Date()): BusinessDate {
  return new Date(now.getTime() + BUSINESS_UTC_OFFSET_MINUTES * 60_000)
    .toISOString()
    .slice(0, 10);
}

/** The business date of an instant (e.g. a record's occurredAt). */
export function businessDateOf(instant: Date | string): BusinessDate {
  return businessToday(
    typeof instant === "string" ? new Date(instant) : instant,
  );
}

/**
 * Adds calendar months, clamping to the last day of the target month:
 * Jan 31 + 1 month = Feb 28/29, and Feb 29 + 12 months = Feb 28.
 */
export function addMonths(value: BusinessDate, months: number): BusinessDate {
  if (!Number.isInteger(months)) {
    throw new RangeError("月数必须是整数");
  }

  const { year, month, day } = toParts(value);
  const index = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(index / 12);
  const targetMonth = (index % 12) + 1;

  return fromParts({
    year: targetYear,
    month: targetMonth,
    day: Math.min(day, daysInMonth(targetYear, targetMonth)),
  });
}

/** The business date `days` days later (earlier when negative). */
export function addDays(value: BusinessDate, days: number): BusinessDate {
  if (!Number.isInteger(days)) throw new RangeError("Days must be whole");
  const parts = toParts(value);
  const shifted = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day) + days * MS_PER_DAY,
  );
  return shifted.toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: BusinessDate, to: BusinessDate): number {
  const a = toParts(from);
  const b = toParts(to);

  return Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) -
      Date.UTC(a.year, a.month - 1, a.day)) /
      MS_PER_DAY,
  );
}

export function compareBusinessDates(
  left: BusinessDate,
  right: BusinessDate,
): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** A DATE column value (UTC midnight) as a business date, and back. */
export function dateColumnToBusinessDate(value: Date): BusinessDate {
  return value.toISOString().slice(0, 10);
}

export function businessDateToDateColumn(value: BusinessDate): Date {
  toParts(value);
  return new Date(`${value}T00:00:00.000Z`);
}
