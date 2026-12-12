/**
 * Turns untrusted model output into a draft suggestion. Pure: no I/O.
 *
 * The model's JSON is data, never instructions. Only the known fields of the
 * chosen kind are kept; each value is trimmed, length-limited and checked
 * for format, and anything that does not fit is dropped with a warning.
 * Identifiers the model may invent (vehicle, user, attachment, part) are
 * never read: the vehicle comes from the URL, attachments from the person.
 */
import { isBusinessDate } from "@/lib/business-date";
import type { ExpenseCategoryName } from "@/lib/cost-types";
import { fromUnits, toUnits } from "@/lib/inventory-math";
import {
  PURCHASE_CHANNELS,
  type PurchaseChannelName,
} from "@/lib/inventory-types";

import type {
  AiDraftKindName,
  AiDraftSuggestion,
  EnergySuggestion,
  ExpenseSuggestion,
  PurchaseLineSuggestion,
  PurchaseSuggestion,
  WorkOrderItemSuggestion,
  WorkOrderSuggestion,
} from "./ai-draft-types";

const EXPENSE_CATEGORY_VALUES: readonly ExpenseCategoryName[] = [
  "INSURANCE",
  "PARKING",
  "TOLL",
  "CAR_WASH",
  "INSPECTION",
  "TAX_FEE",
  "FINE",
  "ACCESSORY",
  "OTHER",
];

export const MAX_DRAFT_LINES = 30;

/** Finds the first JSON object in a model reply (fences and chatter allowed). */
export function parseModelJson(text: string): Record<string, unknown> | null {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const candidates = [trimmed];
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) candidates.push(trimmed.slice(start, end + 1));

  for (const candidate of candidates) {
    try {
      const value: unknown = JSON.parse(candidate);
      if (value && typeof value === "object" && !Array.isArray(value)) {
        return value as Record<string, unknown>;
      }
    } catch {
      // try the next candidate
    }
  }
  return null;
}

class Reader {
  readonly warnings: string[] = [];
  private readonly dropped = new Set<string>();

  constructor(private readonly today: string) {}

  drop(label: string) {
    this.dropped.add(label);
  }

  finish(): string[] {
    if (this.dropped.size > 0) {
      this.warnings.push(
        `以下内容格式不对，已留空请手工填写：${[...this.dropped].join("、")}`,
      );
    }
    return this.warnings;
  }

  text(value: unknown, max: number): string | null {
    if (typeof value === "number" && Number.isFinite(value)) {
      value = String(value);
    }
    if (typeof value !== "string") return null;
    // Control characters are never useful in a form field.
    const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
    if (!cleaned) return null;
    return Array.from(cleaned).slice(0, max).join("");
  }

  decimal(
    value: unknown,
    label: string,
    integerDigits: number,
    scale: number,
  ): string | null {
    if (value === null || value === undefined || value === "") return null;
    let raw: string;
    if (typeof value === "number" && Number.isFinite(value)) {
      raw = String(value);
    } else if (typeof value === "string") {
      raw = value.replace(/[¥￥,，\s]|元|人民币|RMB|CNY/gi, "");
    } else {
      this.drop(label);
      return null;
    }
    const match = /^(\d+)(?:\.(\d+))?$/.exec(raw);
    if (!match || match[1]!.replace(/^0+(?=\d)/, "").length > integerDigits) {
      this.drop(label);
      return null;
    }
    try {
      // Rounds half up to the field's scale (models often add a digit).
      const units = toUnits(raw, Math.max(scale, (match[2] ?? "").length));
      const extra = (match[2] ?? "").length - scale;
      const rounded =
        extra > 0
          ? (units + BigInt(5) * BigInt(10) ** BigInt(extra - 1)) /
            BigInt(10) ** BigInt(extra)
          : units;
      return fromUnits(rounded, scale);
    } catch {
      this.drop(label);
      return null;
    }
  }

  integer(value: unknown, label: string, min: number, max: number) {
    const text = this.decimal(value, label, 6, 0);
    if (text === null) return null;
    const number = Number(text);
    if (number < min || number > max) {
      this.drop(label);
      return null;
    }
    return String(number);
  }

  date(value: unknown, label: string): string | null {
    const text = this.text(value, 40);
    if (text === null) return null;
    const match = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/.exec(
      text,
    );
    const date = match
      ? `${match[1]}-${match[2]!.padStart(2, "0")}-${match[3]!.padStart(2, "0")}`
      : null;
    if (!date || !isBusinessDate(date)) {
      this.drop(label);
      return null;
    }
    if (date > this.today) {
      this.warnings.push(`${label}在今天之后，请核对`);
    }
    return date;
  }

  /** Business-local date and time; a date alone becomes 12:00 with a warning. */
  dateTime(value: unknown, label: string): string | null {
    const text = this.text(value, 40);
    if (text === null) return null;
    const date = this.date(text, label);
    if (date === null) return null;
    const time = /[T\s日](\d{1,2})[:：时](\d{2})/.exec(text);
    if (!time) {
      this.warnings.push(`没有识别到${label}的具体时间，已按 12:00 填写`);
      return `${date}T12:00`;
    }
    const hours = Number(time[1]);
    const minutes = Number(time[2]);
    if (hours > 23 || minutes > 59) {
      this.drop(label);
      return null;
    }
    return `${date}T${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  }

  choice<T extends string>(
    value: unknown,
    label: string,
    allowed: readonly T[],
  ): T | null {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value === "string") {
      const upper = value.trim().toUpperCase() as T;
      if (allowed.includes(upper)) return upper;
    }
    this.drop(label);
    return null;
  }

  bool(value: unknown): boolean | null {
    if (typeof value === "boolean") return value;
    if (value === "true" || value === "是") return true;
    if (value === "false" || value === "否") return false;
    return null;
  }
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function warnIgnored(
  reader: Reader,
  object: Record<string, unknown>,
  known: readonly string[],
) {
  const ignored = Object.keys(object).filter((key) => !known.includes(key));
  if (ignored.length > 0) {
    reader.warnings.push(
      `模型输出中有 ${ignored.length} 个不认识的字段已忽略（${ignored
        .slice(0, 5)
        .map((key) => Array.from(key).slice(0, 30).join(""))
        .join("、")}）`,
    );
  }
}

function sumMoney(values: Array<string | null>): string | null {
  let total = BigInt(0);
  for (const value of values) {
    if (value === null) return null;
    total += toUnits(value, 2);
  }
  return fromUnits(total, 2);
}

function differs(a: string, b: string): boolean {
  const diff = toUnits(a, 2) - toUnits(b, 2);
  return diff > BigInt(1) || diff < BigInt(-1);
}

const ENERGY_KEYS = [
  "type",
  "occurredAt",
  "odometerKm",
  "quantity",
  "totalCost",
  "unitPrice",
  "fuelGrade",
  "isFullTank",
  "stationName",
  "locationName",
  "chargingSite",
  "chargingMode",
  "startSoc",
  "endSoc",
  "durationMinutes",
  "notes",
] as const;

function normalizeEnergy(
  raw: Record<string, unknown>,
  reader: Reader,
): EnergySuggestion {
  warnIgnored(reader, raw, ENERGY_KEYS);
  const fields: EnergySuggestion = {
    type: reader.choice(raw.type, "类型", ["FUEL", "CHARGING"] as const),
    occurredAt: reader.dateTime(raw.occurredAt, "发生时间"),
    odometerKm: reader.decimal(raw.odometerKm, "里程", 9, 1),
    quantity: reader.decimal(raw.quantity, "数量", 7, 3),
    totalCost: reader.decimal(raw.totalCost, "总费用", 10, 2),
    unitPrice: reader.decimal(raw.unitPrice, "单价", 6, 4),
    fuelGrade: reader.text(raw.fuelGrade, 30),
    isFullTank: reader.bool(raw.isFullTank),
    stationName: reader.text(raw.stationName, 120),
    locationName: reader.text(raw.locationName, 160),
    chargingSite: reader.choice(raw.chargingSite, "充电地点类型", [
      "HOME",
      "PUBLIC",
      "WORKPLACE",
      "OTHER",
    ] as const),
    chargingMode: reader.choice(raw.chargingMode, "交流 / 直流", [
      "AC",
      "DC",
    ] as const),
    startSoc: reader.integer(raw.startSoc, "起始电量", 0, 100),
    endSoc: reader.integer(raw.endSoc, "结束电量", 0, 100),
    durationMinutes: reader.integer(raw.durationMinutes, "充电时长", 1, 10080),
    notes: reader.text(raw.notes, 2000),
  };

  if (fields.type === null) reader.warnings.push("没有识别出是加油还是充电");
  if (fields.odometerKm === null) reader.warnings.push("没有识别到里程");
  if (fields.totalCost === null) reader.warnings.push("没有识别到总费用");
  if (fields.quantity && fields.unitPrice && fields.totalCost) {
    const expected = fromUnits(
      (toUnits(fields.quantity, 3) * toUnits(fields.unitPrice, 4) +
        BigInt(50000)) /
        BigInt(100000),
      2,
    );
    if (differs(expected, fields.totalCost)) {
      reader.warnings.push(
        `数量 × 单价约为 ${expected} 元，与总费用 ${fields.totalCost} 元不一致，请核对`,
      );
    }
  }
  if (
    fields.startSoc !== null &&
    fields.endSoc !== null &&
    Number(fields.endSoc) < Number(fields.startSoc)
  ) {
    reader.warnings.push("结束电量低于起始电量，请核对");
  }
  return fields;
}

const EXPENSE_KEYS = [
  "category",
  "title",
  "amount",
  "occurredOn",
  "paidOn",
  "coverageStart",
  "coverageEnd",
  "payee",
  "notes",
] as const;

function normalizeExpense(
  raw: Record<string, unknown>,
  reader: Reader,
): ExpenseSuggestion {
  warnIgnored(reader, raw, EXPENSE_KEYS);
  const fields: ExpenseSuggestion = {
    category: reader.choice(raw.category, "类别", EXPENSE_CATEGORY_VALUES),
    title: reader.text(raw.title, 120),
    amount: reader.decimal(raw.amount, "金额", 10, 2),
    occurredOn: reader.date(raw.occurredOn, "发生日期"),
    paidOn: reader.date(raw.paidOn, "付款日期"),
    coverageStart: reader.date(raw.coverageStart, "覆盖开始"),
    coverageEnd: reader.date(raw.coverageEnd, "覆盖结束"),
    payee: reader.text(raw.payee, 120),
    notes: reader.text(raw.notes, 2000),
  };
  if (fields.amount === null) reader.warnings.push("没有识别到金额");
  if ((fields.coverageStart === null) !== (fields.coverageEnd === null)) {
    reader.warnings.push("覆盖期间只识别到一头，请补全或清空");
  }
  return fields;
}

const PURCHASE_KEYS = [
  "purchasedOn",
  "channel",
  "channelName",
  "orderNumber",
  "sellerName",
  "shippingFee",
  "total",
  "lines",
] as const;
const LINE_KEYS = [
  "name",
  "partNumber",
  "brand",
  "quantity",
  "unit",
  "lineTotal",
] as const;

function normalizePurchase(
  raw: Record<string, unknown>,
  reader: Reader,
): PurchaseSuggestion {
  warnIgnored(reader, raw, PURCHASE_KEYS);
  const rawLines = Array.isArray(raw.lines) ? raw.lines : [];
  if (rawLines.length > MAX_DRAFT_LINES) {
    reader.warnings.push(`明细超过 ${MAX_DRAFT_LINES} 行，只保留前面的行`);
  }
  const lines = rawLines
    .slice(0, MAX_DRAFT_LINES)
    .map((value, index): PurchaseLineSuggestion => {
      const line = asObject(value);
      const label = `第 ${index + 1} 行`;
      return {
        name: reader.text(line.name, 120),
        partNumber: reader.text(line.partNumber, 80),
        brand: reader.text(line.brand, 80),
        quantity: reader.decimal(line.quantity, `${label}数量`, 9, 3),
        unit: reader.text(line.unit, 20),
        lineTotal: reader.decimal(line.lineTotal, `${label}金额`, 10, 2),
      };
    })
    .filter((line) => line.name !== null || line.lineTotal !== null);
  const ignoredLineKeys = rawLines
    .slice(0, MAX_DRAFT_LINES)
    .flatMap((value) =>
      Object.keys(asObject(value)).filter(
        (key) => !(LINE_KEYS as readonly string[]).includes(key),
      ),
    );
  if (ignoredLineKeys.length > 0) {
    reader.warnings.push(
      `明细中有 ${ignoredLineKeys.length} 个不认识的字段已忽略`,
    );
  }

  const fields: PurchaseSuggestion = {
    purchasedOn: reader.date(raw.purchasedOn, "购买日期"),
    channel: reader.choice<PurchaseChannelName>(
      raw.channel,
      "渠道",
      PURCHASE_CHANNELS,
    ),
    channelName: reader.text(raw.channelName, 40),
    orderNumber: reader.text(raw.orderNumber, 80),
    sellerName: reader.text(raw.sellerName, 120),
    shippingFee: reader.decimal(raw.shippingFee, "运费", 10, 2),
    total: reader.decimal(raw.total, "实付合计", 10, 2),
    lines,
  };
  if (lines.length === 0) reader.warnings.push("没有识别到商品明细");
  if (fields.total && lines.length > 0) {
    const sum = sumMoney([
      ...lines.map((line) => line.lineTotal),
      fields.shippingFee ?? "0.00",
    ]);
    if (sum !== null && differs(sum, fields.total)) {
      reader.warnings.push(
        `明细合计加运费为 ${sum} 元，与实付合计 ${fields.total} 元不一致，请核对`,
      );
    }
  }
  return fields;
}

const WORK_ORDER_KEYS = [
  "type",
  "occurredAt",
  "odometerKm",
  "title",
  "providerName",
  "locationName",
  "orderNumber",
  "laborHours",
  "laborCost",
  "totalCost",
  "description",
  "items",
] as const;
const ITEM_KEYS = [
  "name",
  "category",
  "quantity",
  "unit",
  "totalCost",
  "partNumber",
  "brand",
] as const;

function normalizeWorkOrder(
  raw: Record<string, unknown>,
  reader: Reader,
): WorkOrderSuggestion {
  warnIgnored(reader, raw, WORK_ORDER_KEYS);
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  if (rawItems.length > MAX_DRAFT_LINES) {
    reader.warnings.push(`项目超过 ${MAX_DRAFT_LINES} 行，只保留前面的行`);
  }
  const items = rawItems
    .slice(0, MAX_DRAFT_LINES)
    .map((value, index): WorkOrderItemSuggestion => {
      const item = asObject(value);
      const label = `第 ${index + 1} 项`;
      return {
        name: reader.text(item.name, 120),
        category: reader.choice(item.category, `${label}类别`, [
          "PART",
          "CONSUMABLE",
        ] as const),
        quantity: reader.decimal(item.quantity, `${label}数量`, 7, 3),
        unit: reader.text(item.unit, 20),
        totalCost: reader.decimal(item.totalCost, `${label}金额`, 10, 2),
        partNumber: reader.text(item.partNumber, 80),
        brand: reader.text(item.brand, 80),
      };
    })
    .filter((item) => item.name !== null);
  const ignoredItemKeys = rawItems
    .slice(0, MAX_DRAFT_LINES)
    .flatMap((value) =>
      Object.keys(asObject(value)).filter(
        (key) => !(ITEM_KEYS as readonly string[]).includes(key),
      ),
    );
  if (ignoredItemKeys.length > 0) {
    reader.warnings.push(
      `项目中有 ${ignoredItemKeys.length} 个不认识的字段已忽略`,
    );
  }

  const fields: WorkOrderSuggestion = {
    type: reader.choice(raw.type, "类型", ["MAINTENANCE", "REPAIR"] as const),
    occurredAt: reader.dateTime(raw.occurredAt, "维修时间"),
    odometerKm: reader.decimal(raw.odometerKm, "里程", 9, 1),
    title: reader.text(raw.title, 120),
    providerName: reader.text(raw.providerName, 120),
    locationName: reader.text(raw.locationName, 160),
    orderNumber: reader.text(raw.orderNumber, 60),
    laborHours: reader.decimal(raw.laborHours, "工时", 4, 2),
    laborCost: reader.decimal(raw.laborCost, "工时费", 10, 2),
    totalCost: reader.decimal(raw.totalCost, "实付总额", 10, 2),
    description: reader.text(raw.description, 2000),
    items,
  };
  if (items.length === 0) reader.warnings.push("没有识别到维修项目");
  if (fields.odometerKm === null) reader.warnings.push("没有识别到里程");
  if (fields.totalCost && items.length > 0) {
    const sum = sumMoney([
      ...items.map((item) => item.totalCost),
      fields.laborCost ?? "0.00",
    ]);
    if (sum !== null && differs(sum, fields.totalCost)) {
      reader.warnings.push(
        `工时费加各项金额为 ${sum} 元，与实付总额 ${fields.totalCost} 元不一致（可能有套餐或免费项目），请核对`,
      );
    }
  }
  return fields;
}

export type NormalizedDraft = {
  suggestion: AiDraftSuggestion;
  warnings: string[];
};

/**
 * Normalizes a model reply for one draft kind. Returns null when the reply
 * holds no JSON object at all (the caller reports a clear error).
 */
export function normalizeDraftOutput(
  kind: AiDraftKindName,
  modelText: string,
  today: string,
): NormalizedDraft | null {
  const parsed = parseModelJson(modelText);
  if (!parsed) return null;
  // Accept both {fields:{…}} and a bare object.
  const raw =
    parsed.fields && typeof parsed.fields === "object"
      ? asObject(parsed.fields)
      : parsed;
  const reader = new Reader(today);
  let suggestion: AiDraftSuggestion;

  switch (kind) {
    case "ENERGY_RECORD":
      suggestion = { kind, fields: normalizeEnergy(raw, reader) };
      break;
    case "VEHICLE_EXPENSE":
      suggestion = { kind, fields: normalizeExpense(raw, reader) };
      break;
    case "PART_PURCHASE":
      suggestion = { kind, fields: normalizePurchase(raw, reader) };
      break;
    case "WORK_ORDER":
      suggestion = { kind, fields: normalizeWorkOrder(raw, reader) };
      break;
  }

  return { suggestion, warnings: reader.finish().slice(0, 20) };
}

/** One-line summary for lists. */
export function summarizeSuggestion(suggestion: AiDraftSuggestion): string {
  switch (suggestion.kind) {
    case "ENERGY_RECORD": {
      const f = suggestion.fields;
      const kind =
        f.type === "CHARGING" ? "充电" : f.type === "FUEL" ? "加油" : "能源";
      return [
        kind,
        f.occurredAt?.slice(0, 10),
        f.totalCost && `¥${f.totalCost}`,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    case "VEHICLE_EXPENSE": {
      const f = suggestion.fields;
      return [f.title ?? "费用", f.occurredOn, f.amount && `¥${f.amount}`]
        .filter(Boolean)
        .join(" · ");
    }
    case "PART_PURCHASE": {
      const f = suggestion.fields;
      return [
        (f.lines[0]?.name ?? "零件采购") +
          (f.lines.length > 1 ? ` 等 ${f.lines.length} 项` : ""),
        f.total && `¥${f.total}`,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    case "WORK_ORDER": {
      const f = suggestion.fields;
      return [
        f.title ?? f.providerName ?? "维修工单",
        `${f.items.length} 项`,
        f.totalCost && `¥${f.totalCost}`,
      ]
        .filter(Boolean)
        .join(" · ");
    }
  }
}

/** Reads a stored suggestion back (the column is JSON). */
export function readSuggestion(
  kind: AiDraftKindName,
  stored: unknown,
): AiDraftSuggestion {
  const object = asObject(stored);
  return { kind, fields: asObject(object.fields) } as AiDraftSuggestion;
}
