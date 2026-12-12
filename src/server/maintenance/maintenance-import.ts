/**
 * CSV back-fill parsing. Pure: the caller supplies the vehicle's rules and
 * existing events, so the same function backs both the preview and the
 * confirmed import (which parses again on the server).
 */
import {
  MAINTENANCE_EVENT_KIND_LABELS,
  MAX_IMPORT_ROWS,
  type ImportPreviewDto,
  type ImportPreviewRow,
  type MaintenanceDatePrecisionName,
  type MaintenanceEventKindName,
} from "@/lib/maintenance-types";
import { normalizeRuleName } from "@/lib/maintenance-plan";
import { odometerToTenths } from "@/lib/odometer-timeline";

import { normalizePerformedOn } from "./maintenance-validation";

export type ImportRuleRef = { id: string; itemName: string; isActive: boolean };
export type ImportExistingEvent = {
  ruleId: string;
  kind: MaintenanceEventKindName;
  performedOn: string | null;
  odometerKm: string | null;
};

const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const KIND_BY_LABEL = new Map<string, MaintenanceEventKindName>(
  Object.entries(MAINTENANCE_EVENT_KIND_LABELS).flatMap(([kind, label]) => [
    [label, kind as MaintenanceEventKindName],
    [kind.toLowerCase(), kind as MaintenanceEventKindName],
  ]),
);
const HEADER_NAMES = ["项目", "类型", "日期", "里程", "备注"];

/** RFC 4180 style: quoted fields, doubled quotes, CRLF or LF line ends. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let index = text.charCodeAt(0) === 0xfeff ? 1 : 0;

  for (; index < text.length; index += 1) {
    const char = text[index]!;

    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"' && field === "") {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function precisionOf(value: string): MaintenanceDatePrecisionName | null {
  if (value === "") return "UNKNOWN";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return "DAY";
  if (/^\d{4}-\d{2}$/.test(value)) return "MONTH";
  if (/^\d{4}$/.test(value)) return "YEAR";
  return null;
}

function duplicateKey(
  event: Omit<ImportExistingEvent, "odometerKm"> & {
    odometerKm: string | null;
  },
) {
  const km =
    event.odometerKm === null ? "" : String(odometerToTenths(event.odometerKm));
  return `${event.ruleId}|${event.kind}|${event.performedOn ?? ""}|${km}`;
}

export function previewImport(
  csv: string,
  rules: readonly ImportRuleRef[],
  existing: readonly ImportExistingEvent[],
): ImportPreviewDto {
  const parsed = parseCsv(csv).filter((cells) =>
    cells.some((cell) => cell.trim() !== ""),
  );
  const hasHeader =
    parsed.length > 0 && parsed[0]![0]!.trim() === HEADER_NAMES[0];
  const dataRows = hasHeader ? parsed.slice(1) : parsed;
  const seen = new Set(existing.map(duplicateKey));
  const rows: ImportPreviewRow[] = [];

  if (dataRows.length > MAX_IMPORT_ROWS) {
    return {
      rows: [],
      errorCount: 1,
      duplicateCount: 0,
      importableCount: 0,
      tooManyRows: true,
    };
  }

  for (const [offset, cells] of dataRows.entries()) {
    const line = offset + (hasHeader ? 2 : 1);
    const [
      itemRaw = "",
      kindRaw = "",
      dateRaw = "",
      kmRaw = "",
      notesRaw = "",
      ...extra
    ] = cells.map((cell) => cell.trim());
    const errors: string[] = [];

    if (extra.some((cell) => cell !== ""))
      errors.push("列数过多（应为：项目,类型,日期,里程,备注）");
    if (cells.some((cell) => CONTROL_CHARS.test(cell)))
      errors.push("包含无效字符");

    const matchingRules = rules.filter(
      (rule) =>
        rule.isActive &&
        normalizeRuleName(rule.itemName) === normalizeRuleName(itemRaw),
    );
    let ruleId: string | null = null;

    if (!itemRaw) errors.push("缺少项目");
    else if (matchingRules.length === 0) errors.push("没有这个项目的启用规则");
    else if (matchingRules.length > 1)
      errors.push("有多条同名规则，请先处理规则冲突");
    else ruleId = matchingRules[0]!.id;

    const kind =
      KIND_BY_LABEL.get(kindRaw.toLowerCase()) ??
      KIND_BY_LABEL.get(kindRaw) ??
      null;
    if (!kind) errors.push("类型应为 更换 / 检查 / 补充 / 其他 / 起算点");

    const precision = precisionOf(dateRaw);
    let performedOn: string | null = null;

    if (!precision) {
      errors.push("日期格式应为 YYYY-MM-DD、YYYY-MM、YYYY 或留空");
    } else {
      const normalized = normalizePerformedOn(precision, dateRaw || null);
      if (normalized.ok) performedOn = normalized.date;
      else errors.push(normalized.message);
    }

    let odometerKm: string | null = null;
    if (kmRaw) {
      if (/^\d{1,7}(\.\d)?$/.test(kmRaw))
        odometerKm = kmRaw.replace(/\.0$/, "");
      else errors.push("里程格式不正确（最多一位小数）");
    }

    if (precision === "UNKNOWN" && odometerKm === null && errors.length === 0) {
      errors.push("日期和里程不能都为空");
    }

    if (Array.from(notesRaw).length > 1000) errors.push("备注不能超过 1000 字");

    let duplicate = false;
    if (errors.length === 0 && ruleId && kind) {
      const key = duplicateKey({ ruleId, kind, performedOn, odometerKm });
      duplicate = seen.has(key);
      seen.add(key);
    }

    rows.push({
      line,
      itemName: itemRaw,
      ruleId,
      kind,
      performedOn,
      datePrecision: precision,
      odometerKm,
      notes: notesRaw || null,
      errors,
      duplicate,
    });
  }

  const errorCount = rows.filter((row) => row.errors.length > 0).length;
  const duplicateCount = rows.filter((row) => row.duplicate).length;

  return {
    rows,
    errorCount,
    duplicateCount,
    importableCount: rows.length - errorCount - duplicateCount,
    tooManyRows: false,
  };
}
