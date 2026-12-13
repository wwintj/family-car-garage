/**
 * M14: reads a CSV log exported by an OBD-II app (Car Scanner, Torque, …)
 * in the browser and turns it into a short list of readings. Pure and
 * dependency-free so it can be unit tested; nothing here talks to a car.
 */

export const OBD_IMPORT_MAX_ROWS = 200;
export const OBD_IMPORT_MAX_FILE_BYTES = 5 * 1024 * 1024;

export type ObdField = "time" | "odometer" | "fuel" | "soc" | "range";
export type ObdColumnMap = Partial<Record<ObdField, number>>;
export type ObdDistanceUnit = "km" | "mi";
export type ObdSampling = "day" | "hour";

export type ObdReading = {
  observedAt: string;
  odometerKm: string | null;
  fuelLevelPercent: number | null;
  socPercent: number | null;
  rangeKm: number | null;
};

export type ObdParseResult = {
  headers: string[];
  rows: string[][];
};

export type ObdBuildResult = {
  readings: ObdReading[];
  totalRows: number;
  /** Rows with a usable time and at least one value, before sampling. */
  usableRows: number;
  dropped: {
    badTime: number;
    noValue: number;
    outOfRange: number;
    future: number;
    overLimit: number;
  };
};

const MILE_IN_KM = 1.609344;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1_000;

function detectDelimiter(firstLine: string): string {
  const candidates = [",", ";", "\t"];
  let best = ",";
  let bestCount = 0;
  for (const candidate of candidates) {
    const count = firstLine.split(candidate).length - 1;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

/** Splits CSV text into rows; handles quoted fields and "" escapes. */
export function parseObdCsv(text: string): ObdParseResult {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = detectDelimiter(firstLine);
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let quoted = false;

  for (let index = 0; index < clean.length; index += 1) {
    const char = clean[index]!;
    if (quoted) {
      if (char === '"') {
        if (clean[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field === "") {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field.trim());
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && clean[index + 1] === "\n") index += 1;
      row.push(field.trim());
      field = "";
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== "")) rows.push(row);

  const [headers = [], ...body] = rows;
  return { headers, rows: body };
}

const FIELD_PATTERNS: Record<ObdField, RegExp[]> = {
  time: [
    /^(time|timestamp|date ?time|datetime|date|gps ?time|device ?time)\b/i,
    /时间|日期/,
  ],
  odometer: [/odometer|odo\b|mileage|total ?distance|总里程|里程表|里程/i],
  fuel: [/fuel ?(tank )?level|fuel ?%|燃油液位|油量|油位/i],
  soc: [/state of charge|\bsoc\b|battery ?level|电量|荷电/i],
  range: [/range|distance to empty|\bdte\b|续航/i],
};

/** Guesses which column holds which value from the header names. */
export function guessObdColumns(headers: string[]): ObdColumnMap {
  const map: ObdColumnMap = {};
  const taken = new Set<number>();
  const order: ObdField[] = ["time", "soc", "fuel", "range", "odometer"];
  for (const field of order) {
    const index = headers.findIndex(
      (header, position) =>
        !taken.has(position) &&
        FIELD_PATTERNS[field].some((pattern) => pattern.test(header)),
    );
    if (index !== -1) {
      map[field] = index;
      taken.add(index);
    }
  }
  return map;
}

/** Whether a header says its distance is in miles. */
export function headerUsesMiles(header: string | undefined): boolean {
  return header ? /\(mi(les?)?\)|\bmiles?\b|\bmi\b/i.test(header) : false;
}

function parseNumber(value: string | undefined): number | null {
  if (value === undefined) return null;
  const text = value.trim().replace(/\s/g, "").replace(/%$/, "");
  if (text === "" || text === "-" || /^n\/?a$/i.test(text)) return null;
  // "12,345" and "12,345.6" use thousands separators; "12,5" is a decimal
  // comma (European apps). Anything else with a comma is rejected.
  const normal = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)
    ? text.replace(/,/g, "")
    : text.includes(".")
      ? text
      : text.replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(normal)) return null;
  const parsed = Number(normal);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Parses a log time. Accepts ISO 8601 with offset, "YYYY-MM-DD HH:mm[:ss]"
 * (read as Asia/Shanghai), and Unix seconds / milliseconds.
 */
export function parseObdTime(value: string | undefined): Date | null {
  if (!value) return null;
  const text = value.trim();
  if (/^\d{10}(\.\d+)?$/.test(text)) return new Date(Number(text) * 1_000);
  if (/^\d{13}$/.test(text)) return new Date(Number(text));
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(text)) {
    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const local =
    /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/.exec(
      text,
    );
  if (!local) return null;
  const [, y, mo, d, h, mi, s] = local;
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = Number(s ?? "0");
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null;
  }
  const utc =
    Date.UTC(Number(y), month - 1, day, hour, minute, second) -
    SHANGHAI_OFFSET_MS;
  const parsed = new Date(utc);
  // Reject dates that rolled over, such as 2026-02-30.
  return new Date(utc + SHANGHAI_OFFSET_MS).getUTCDate() === day
    ? parsed
    : null;
}

function sampleKey(date: Date, sampling: ObdSampling): string {
  const local = new Date(date.getTime() + SHANGHAI_OFFSET_MS).toISOString();
  return sampling === "day" ? local.slice(0, 10) : local.slice(0, 13);
}

function percent(value: number | null): number | null | "bad" {
  if (value === null) return null;
  const rounded = Math.round(value);
  return rounded >= 0 && rounded <= 100 ? rounded : "bad";
}

export function buildObdReadings(
  parsed: ObdParseResult,
  options: {
    columns: ObdColumnMap;
    distanceUnit: ObdDistanceUnit;
    sampling: ObdSampling;
    allowFuel: boolean;
    allowSoc: boolean;
    now?: Date;
  },
): ObdBuildResult {
  const { columns } = options;
  const now = (options.now ?? new Date()).getTime();
  const factor = options.distanceUnit === "mi" ? MILE_IN_KM : 1;
  const dropped = {
    badTime: 0,
    noValue: 0,
    outOfRange: 0,
    future: 0,
    overLimit: 0,
  };
  const latestBySample = new Map<string, { at: Date; reading: ObdReading }>();
  let usableRows = 0;

  for (const row of parsed.rows) {
    const at =
      columns.time === undefined ? null : parseObdTime(row[columns.time]);
    if (!at) {
      dropped.badTime += 1;
      continue;
    }
    if (at.getTime() > now + 5 * 60 * 1_000) {
      dropped.future += 1;
      continue;
    }
    const pick = (field: ObdField) =>
      columns[field] === undefined ? null : parseNumber(row[columns[field]!]);
    const odometer = pick("odometer");
    const fuel = options.allowFuel ? percent(pick("fuel")) : null;
    const soc = options.allowSoc ? percent(pick("soc")) : null;
    const range = pick("range");

    const odometerKm =
      odometer === null ? null : Math.round(odometer * factor * 10) / 10;
    const rangeKm = range === null ? null : Math.round(range * factor);
    if (
      fuel === "bad" ||
      soc === "bad" ||
      (odometerKm !== null && (odometerKm < 0 || odometerKm > 999_999_999)) ||
      (rangeKm !== null && (rangeKm < 0 || rangeKm > 5_000))
    ) {
      dropped.outOfRange += 1;
      continue;
    }
    if (
      odometerKm === null &&
      fuel === null &&
      soc === null &&
      rangeKm === null
    ) {
      dropped.noValue += 1;
      continue;
    }
    usableRows += 1;
    const reading: ObdReading = {
      observedAt: new Date(
        Math.floor(at.getTime() / 1_000) * 1_000,
      ).toISOString(),
      odometerKm:
        odometerKm === null ? null : odometerKm.toFixed(1).replace(/\.0$/, ""),
      fuelLevelPercent: fuel,
      socPercent: soc,
      rangeKm,
    };
    const key = sampleKey(at, options.sampling);
    const current = latestBySample.get(key);
    if (!current || current.at.getTime() <= at.getTime()) {
      latestBySample.set(key, { at, reading });
    }
  }

  const sorted = [...latestBySample.values()]
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map((item) => item.reading);
  // Keep the most recent readings when the log is longer than the limit.
  const readings = sorted.slice(-OBD_IMPORT_MAX_ROWS);
  dropped.overLimit = sorted.length - readings.length;

  return {
    readings,
    totalRows: parsed.rows.length,
    usableRows,
    dropped,
  };
}
