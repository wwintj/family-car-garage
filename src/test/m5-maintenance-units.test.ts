import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  addMonths,
  businessDateToDateColumn,
  businessToday,
  dateColumnToBusinessDate,
  daysBetween,
  isBusinessDate,
} from "@/lib/business-date";
import {
  comparePlans,
  computeMaintenancePlan,
  detectRuleConflicts,
  latestEvent,
  type PlanCbsInput,
  type PlanEventInput,
  type PlanOdometerInput,
  type PlanRuleInput,
} from "@/lib/maintenance-plan";
import {
  parseCsv,
  previewImport,
} from "@/server/maintenance/maintenance-import";
import {
  correctEventSchema,
  createCbsReadingSchema,
  createEventSchema,
  normalizePerformedOn,
  ruleFieldsSchema,
} from "@/server/maintenance/maintenance-validation";

/** Synthetic data only: no real vehicles, plates or people. */

function readSource(relativePath: string): string {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

function listFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const full = path.join(directory, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

const rule = (overrides: Partial<PlanRuleInput> = {}): PlanRuleInput => ({
  itemName: "制动液",
  action: "REPLACE",
  kind: "INTERVAL",
  firstIntervalKm: null,
  firstIntervalMonths: null,
  intervalKm: null,
  intervalMonths: 24,
  isActive: true,
  ...overrides,
});

let seq = 0;
const event = (overrides: Partial<PlanEventInput> = {}): PlanEventInput => ({
  id: `e${(seq += 1)}`,
  kind: "REPLACE",
  performedOn: "2026-12-12",
  datePrecision: "DAY",
  odometerKm: null,
  createdAt: `2026-12-12T00:00:${String(seq % 60).padStart(2, "0")}.000Z`,
  ...overrides,
});

const odometer = (
  overrides: Partial<PlanOdometerInput> = {},
): PlanOdometerInput => ({
  currentKm: null,
  hasConflict: false,
  resetDates: [],
  ...overrides,
});

function plan(input: {
  rule?: Partial<PlanRuleInput>;
  events?: PlanEventInput[];
  cbs?: PlanCbsInput[];
  odometer?: Partial<PlanOdometerInput>;
  today?: string;
}) {
  return computeMaintenancePlan({
    rule: rule(input.rule),
    events: input.events ?? [],
    cbsReadings: input.cbs ?? [],
    odometer: odometer(input.odometer),
    today: input.today ?? "2026-12-12",
  });
}

describe("M5 business dates", () => {
  it("adds months with month-end clamping", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-12-31", 2)).toBe("2027-02-28");
    expect(addMonths("2027-03-31", -1)).toBe("2027-02-28");
    expect(addMonths("2026-05-30", 9)).toBe("2027-02-28");
    expect(addMonths("2026-12-12", 24)).toBe("2028-12-12");
  });

  it("handles leap days", () => {
    expect(addMonths("2028-02-29", 12)).toBe("2029-02-28");
    expect(addMonths("2028-02-29", 48)).toBe("2032-02-29");
    expect(addMonths("2027-02-28", 12)).toBe("2028-02-28");
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2);
    expect(daysBetween("2027-02-28", "2027-03-01")).toBe(1);
    expect(daysBetween("2026-12-12", "2028-12-12")).toBe(731);
    expect(daysBetween("2027-01-01", "2026-12-31")).toBe(-1);
  });

  it("rejects invalid dates and fractional months", () => {
    for (const value of [
      "2027-02-29",
      "2026-13-01",
      "2026-00-10",
      "2026-1-1",
      "",
      "abcd-ef-gh",
      "1800-01-01",
    ]) {
      expect(isBusinessDate(value), value).toBe(false);
    }
    expect(isBusinessDate("2028-02-29")).toBe(true);
    expect(() => addMonths("2026-01-01", 1.5)).toThrow(RangeError);
    expect(() => addMonths("2026-02-30", 1)).toThrow(RangeError);
  });

  it("uses the Asia/Shanghai calendar day, whatever the server zone", () => {
    expect(businessToday(new Date("2026-12-11T15:59:59.000Z"))).toBe(
      "2026-12-11",
    );
    expect(businessToday(new Date("2026-12-11T16:00:00.000Z"))).toBe(
      "2026-12-12",
    );
    expect(
      dateColumnToBusinessDate(businessDateToDateColumn("2028-02-29")),
    ).toBe("2028-02-29");
  });
});

describe("M5 plan engine: intervals", () => {
  it("brake fluid every 24 months, replaced 2026-12-12, is due 2028-12-12", () => {
    const result = plan({ events: [event()] });

    expect(result).toMatchObject({
      status: "OK",
      basis: "REGULAR",
      dueDate: "2028-12-12",
      daysRemaining: 731,
      dateStatus: "OK",
      firstTrigger: "DATE",
      dueDateEstimated: false,
    });
    expect(result.baseline?.performedOn).toBe("2026-12-12");
  });

  it("an inspection does not reset a replacement rule", () => {
    const result = plan({
      events: [event(), event({ kind: "INSPECT", performedOn: "2027-06-01" })],
    });

    expect(result.dueDate).toBe("2028-12-12");
    expect(result.baseline?.kind).toBe("REPLACE");
  });

  it("a replacement also resets inspection and top-up rules", () => {
    const inspect = plan({
      rule: { action: "INSPECT", intervalMonths: 12 },
      events: [
        event({ kind: "INSPECT", performedOn: "2026-01-10" }),
        event({ performedOn: "2026-06-01" }),
      ],
    });
    expect(inspect.dueDate).toBe("2027-06-01");

    const topUp = plan({
      rule: { action: "TOP_UP", intervalMonths: 6 },
      events: [event({ kind: "INSPECT", performedOn: "2026-10-01" })],
    });
    expect(topUp.status).toBe("NEEDS_BASELINE");
  });

  it("never invents a plan without a baseline", () => {
    const result = plan({
      rule: { intervalKm: 10000 },
      odometer: { currentKm: "5000" },
    });

    expect(result.status).toBe("NEEDS_BASELINE");
    expect(result.dueDate).toBeNull();
    expect(result.dueKm).toBeNull();
  });

  it("uses the first interval from a baseline, then the regular one", () => {
    const baseline = event({
      kind: "BASELINE",
      performedOn: "2026-01-15",
      odometerKm: "10",
    });
    const first = {
      firstIntervalMonths: 6,
      firstIntervalKm: 5000,
      intervalMonths: 12,
      intervalKm: 10000,
    };

    const early = plan({
      rule: first,
      events: [baseline],
      odometer: { currentKm: "4500" },
      today: "2026-06-01",
    });
    expect(early).toMatchObject({
      basis: "FIRST",
      dueDate: "2026-07-15",
      dueKm: "5010",
      kmRemaining: "510",
      kmStatus: "OK",
      status: "OK",
    });

    const soon = plan({
      rule: first,
      events: [baseline],
      odometer: { currentKm: "4600" },
      today: "2026-06-01",
    });
    expect(soon).toMatchObject({
      kmStatus: "DUE_SOON",
      status: "DUE_SOON",
      firstTrigger: "MILEAGE",
    });

    const afterService = plan({
      rule: first,
      events: [
        baseline,
        event({ performedOn: "2026-07-10", odometerKm: "4900" }),
      ],
      odometer: { currentKm: "5200" },
      today: "2026-08-01",
    });
    expect(afterService).toMatchObject({
      basis: "REGULAR",
      dueDate: "2027-07-10",
      dueKm: "14900",
    });
  });

  it("a real service after the baseline wins even without a first interval", () => {
    const result = plan({
      events: [
        event({ kind: "BASELINE", performedOn: "2025-01-01" }),
        event({ performedOn: "2026-02-01" }),
      ],
    });

    expect(result.baseline?.kind).toBe("REPLACE");
    expect(result.dueDate).toBe("2028-02-01");
  });

  it("is overdue on the due date and due soon within 30 days", () => {
    expect(plan({ events: [event()], today: "2028-12-12" })).toMatchObject({
      status: "OVERDUE",
      daysRemaining: 0,
    });
    expect(plan({ events: [event()], today: "2028-11-12" })).toMatchObject({
      status: "DUE_SOON",
      daysRemaining: 30,
    });
    expect(plan({ events: [event()], today: "2028-11-11" })).toMatchObject({
      status: "OK",
      daysRemaining: 31,
    });
  });

  it("takes the more urgent direction: whichever comes first", () => {
    const result = plan({
      rule: { intervalMonths: 12, intervalKm: 10000 },
      events: [event({ performedOn: "2026-01-01", odometerKm: "20000" })],
      odometer: { currentKm: "30500" },
      today: "2026-03-01",
    });

    expect(result).toMatchObject({
      dateStatus: "OK",
      kmStatus: "OVERDUE",
      status: "OVERDUE",
      firstTrigger: "MILEAGE",
      kmRemaining: "-500",
    });
  });

  it("when both are fine, the trigger is the direction used up most", () => {
    const result = plan({
      rule: { intervalMonths: 12, intervalKm: 10000 },
      events: [event({ performedOn: "2026-01-01", odometerKm: "20000" })],
      odometer: { currentKm: "28000" },
      today: "2026-03-01",
    });

    expect(result).toMatchObject({ status: "OK", firstTrigger: "MILEAGE" });
  });

  it("dates with a month or year precision start at the earliest day and are marked", () => {
    const month = plan({
      rule: { intervalMonths: 12 },
      events: [event({ performedOn: "2024-05-01", datePrecision: "MONTH" })],
      today: "2024-06-01",
    });
    expect(month).toMatchObject({
      dueDate: "2025-05-01",
      dueDateEstimated: true,
    });

    const year = plan({
      events: [event({ performedOn: "2023-01-01", datePrecision: "YEAR" })],
      today: "2024-06-01",
    });
    expect(year).toMatchObject({
      dueDate: "2025-01-01",
      dueDateEstimated: true,
    });
  });

  it("an unknown date only blocks the date direction", () => {
    const result = plan({
      rule: { intervalMonths: 24, intervalKm: 40000 },
      events: [
        event({
          performedOn: null,
          datePrecision: "UNKNOWN",
          odometerKm: "30000",
        }),
      ],
      odometer: { currentKm: "50000" },
    });

    expect(result).toMatchObject({
      dateUnavailable: "UNKNOWN_DATE",
      dueDate: null,
      dueKm: "70000",
      kmStatus: "OK",
      status: "OK",
      firstTrigger: "MILEAGE",
    });

    const blocked = plan({
      events: [
        event({ performedOn: null, datePrecision: "UNKNOWN", odometerKm: "1" }),
      ],
    });
    expect(blocked.status).toBe("INDETERMINATE");
  });

  it("does not judge mileage it cannot trust", () => {
    const base = {
      rule: { intervalMonths: null, intervalKm: 10000 },
      events: [event({ odometerKm: "1000" })],
    };

    expect(plan({ ...base }).kmUnavailable).toBe("NO_CURRENT");
    expect(
      plan({ ...base, odometer: { currentKm: "5000", hasConflict: true } }),
    ).toMatchObject({
      kmUnavailable: "ODOMETER_CONFLICT",
      status: "INDETERMINATE",
      dueKm: "11000",
    });
    expect(
      plan({
        ...base,
        odometer: { currentKm: "500", resetDates: ["2027-01-05"] },
      }).kmUnavailable,
    ).toBe("ODOMETER_RESET");
    expect(
      plan({
        ...base,
        odometer: { currentKm: "5000", resetDates: ["2026-01-05"] },
      }).kmUnavailable,
    ).toBeNull();
    expect(
      plan({
        rule: { intervalKm: 10000 },
        events: [event()],
        odometer: { currentKm: "5" },
      }).kmUnavailable,
    ).toBe("NO_BASELINE_KM");
  });

  it("condition checks never get a date, and inactive rules are not planned", () => {
    const condition = plan({
      rule: { kind: "CONDITION", action: "INSPECT", intervalMonths: null },
      events: [event({ kind: "INSPECT" })],
    });
    expect(condition).toMatchObject({
      status: "CONDITION",
      dueDate: null,
      dueKm: null,
    });
    expect(condition.baseline?.kind).toBe("INSPECT");

    expect(
      plan({ rule: { isActive: false }, events: [event()] }),
    ).toMatchObject({ status: "INACTIVE", dueDate: null });
  });

  it("is a pure function: replaying a correction just recomputes", () => {
    const original = event({ performedOn: "2026-12-12" });
    const before = plan({ events: [original] });
    const after = plan({
      events: [{ ...original, performedOn: "2026-11-30" }],
    });

    expect(before.dueDate).toBe("2028-12-12");
    expect(after.dueDate).toBe("2028-11-30");
    expect(plan({ events: [] }).status).toBe("NEEDS_BASELINE");
  });
});

describe("M5 plan engine: ordering and CBS", () => {
  it("orders events by date, then mileage, then entry time", () => {
    const a = event({ performedOn: "2026-05-01", odometerKm: "100" });
    const b = event({ performedOn: "2026-05-01", odometerKm: "200" });
    const c = event({ performedOn: "2026-04-01", odometerKm: "900" });
    expect(latestEvent([b, c, a])?.id).toBe(b.id);

    const undatedHigher = event({
      performedOn: null,
      datePrecision: "UNKNOWN",
      odometerKm: "300",
    });
    expect(latestEvent([a, b, undatedHigher])?.id).toBe(undatedHigher.id);

    const undatedLower = event({
      performedOn: null,
      datePrecision: "UNKNOWN",
      odometerKm: "50",
    });
    expect(latestEvent([a, undatedLower])?.id).toBe(a.id);
    expect(latestEvent([])).toBeNull();
  });

  const cbsRule = { kind: "CBS" as const, intervalMonths: null };
  const reading: PlanCbsInput = {
    id: "r1",
    observedOn: "2026-10-01",
    dueOn: "2027-03-01",
    remainingKm: 8000,
    odometerKm: "20000",
    createdAt: "2026-10-01T02:00:00.000Z",
  };

  it("CBS follows the latest vehicle reading", () => {
    expect(plan({ rule: cbsRule }).status).toBe("NEEDS_BASELINE");

    const result = plan({
      rule: cbsRule,
      cbs: [reading],
      odometer: { currentKm: "21000" },
    });
    expect(result).toMatchObject({
      basis: "CBS",
      cbsReadingId: "r1",
      dueDate: "2027-03-01",
      daysRemaining: 79,
      dueKm: "28000",
      kmRemaining: "7000",
      status: "OK",
      firstTrigger: "DATE",
    });

    const newer = {
      ...reading,
      id: "r2",
      observedOn: "2026-12-01",
      dueOn: "2026-12-20",
    };
    expect(
      plan({
        rule: cbsRule,
        cbs: [reading, newer],
        odometer: { currentKm: "21000" },
      }),
    ).toMatchObject({
      cbsReadingId: "r2",
      status: "DUE_SOON",
    });
  });

  it("CBS waits for a new reading after the work is done", () => {
    const result = plan({
      rule: cbsRule,
      cbs: [reading],
      events: [event({ performedOn: "2026-11-01" })],
      odometer: { currentKm: "21000" },
    });

    expect(result).toMatchObject({ status: "AWAITING_CBS", dueDate: null });
    expect(
      plan({
        rule: cbsRule,
        cbs: [{ ...reading, odometerKm: null }],
        odometer: { currentKm: "1" },
      }).kmUnavailable,
    ).toBe("NO_BASELINE_KM");
  });

  it("flags every active rule sharing an item and action", () => {
    const conflicts = detectRuleConflicts([
      { id: "a", rule: rule({ itemName: "机油" }) },
      { id: "b", rule: rule({ itemName: " 机 油 ", intervalMonths: 12 }) },
      { id: "c", rule: rule({ itemName: "机油", action: "INSPECT" }) },
      { id: "d", rule: rule({ itemName: "机油", isActive: false }) },
      { id: "e", rule: rule({ itemName: "空调滤芯" }) },
    ]);

    expect([...conflicts].sort()).toEqual(["a", "b"]);
  });

  it("sorts the most urgent first", () => {
    const entries = [
      { itemName: "B", plan: plan({ events: [event()] }) },
      { itemName: "A", plan: plan({ events: [] }) },
      { itemName: "C", plan: plan({ events: [event()], today: "2029-01-01" }) },
      { itemName: "D", plan: plan({ rule: { isActive: false } }) },
    ];

    expect(
      [...entries].sort(comparePlans).map((entry) => entry.itemName),
    ).toEqual(["C", "A", "B", "D"]);
  });
});

describe("M5 validation", () => {
  const fields = {
    itemName: "机油",
    action: "REPLACE",
    kind: "INTERVAL",
    category: "CUSTOM",
    intervalKm: 10000,
  };

  it("checks rule shapes", () => {
    expect(ruleFieldsSchema.safeParse(fields).success).toBe(true);
    expect(
      ruleFieldsSchema.safeParse({ ...fields, intervalKm: null }).success,
    ).toBe(false);
    expect(
      ruleFieldsSchema.safeParse({
        ...fields,
        kind: "CONDITION",
        condition: "漏油时",
      }).success,
    ).toBe(false);
    expect(
      ruleFieldsSchema.safeParse({
        ...fields,
        kind: "CONDITION",
        intervalKm: null,
        condition: "漏油时",
      }).success,
    ).toBe(true);
    expect(
      ruleFieldsSchema.safeParse({
        ...fields,
        kind: "CONDITION",
        intervalKm: null,
      }).success,
    ).toBe(false);
    expect(
      ruleFieldsSchema.safeParse({
        ...fields,
        kind: "CBS",
        firstIntervalKm: 1000,
      }).success,
    ).toBe(false);
    expect(
      ruleFieldsSchema.safeParse({ ...fields, kind: "CBS", intervalKm: null })
        .success,
    ).toBe(true);
    expect(
      ruleFieldsSchema.safeParse({ ...fields, intervalKm: 0 }).success,
    ).toBe(false);
    expect(
      ruleFieldsSchema.safeParse({ ...fields, intervalKm: 1.5 }).success,
    ).toBe(false);
    expect(
      ruleFieldsSchema.safeParse({ ...fields, itemName: "  " }).success,
    ).toBe(false);
    expect(
      ruleFieldsSchema.safeParse({ ...fields, notes: "a\u0000b" }).success,
    ).toBe(false);
  });

  it("normalises dates by precision", () => {
    expect(normalizePerformedOn("DAY", "2028-02-29")).toEqual({
      ok: true,
      date: "2028-02-29",
    });
    expect(normalizePerformedOn("MONTH", "2024-02")).toEqual({
      ok: true,
      date: "2024-02-01",
    });
    expect(normalizePerformedOn("YEAR", "2023")).toEqual({
      ok: true,
      date: "2023-01-01",
    });
    expect(normalizePerformedOn("UNKNOWN", null)).toEqual({
      ok: true,
      date: null,
    });
    expect(normalizePerformedOn("DAY", "2027-02-29").ok).toBe(false);
    expect(normalizePerformedOn("MONTH", "2024-13").ok).toBe(false);
    expect(normalizePerformedOn("MONTH", "2024-02-01").ok).toBe(false);
    expect(normalizePerformedOn("UNKNOWN", "2024").ok).toBe(false);
    expect(normalizePerformedOn("YEAR", null).ok).toBe(false);
  });

  it("requires a date or a mileage on every event", () => {
    const base = {
      ruleId: "rule1",
      kind: "REPLACE",
      datePrecision: "UNKNOWN",
      performedOn: null,
    };

    expect(createEventSchema.safeParse(base).success).toBe(false);
    const parsed = createEventSchema.safeParse({
      ...base,
      odometerKm: "12000.5",
    });
    expect(parsed.success && parsed.data.performedOn).toBeNull();
    expect(
      createEventSchema.safeParse({ ...base, odometerKm: "12000.55" }).success,
    ).toBe(false);
    const month = createEventSchema.safeParse({
      ...base,
      datePrecision: "MONTH",
      performedOn: "2024-05",
    });
    expect(month.success && month.data.performedOn).toBe("2024-05-01");

    const correction = {
      kind: "REPLACE",
      datePrecision: "UNKNOWN",
      performedOn: null,
      correctionReason: "录错",
    };
    expect(
      correctEventSchema.safeParse({ ...correction, isVoided: false }).success,
    ).toBe(false);
    expect(
      correctEventSchema.safeParse({ ...correction, isVoided: true }).success,
    ).toBe(true);
    expect(
      correctEventSchema.safeParse({
        ...correction,
        isVoided: true,
        correctionReason: "",
      }).success,
    ).toBe(false);
  });

  it("requires a due date or remaining km on a CBS reading", () => {
    const base = { ruleId: "rule1", observedOn: "2026-12-12" };
    expect(createCbsReadingSchema.safeParse(base).success).toBe(false);
    expect(
      createCbsReadingSchema.safeParse({ ...base, remainingKm: 3000 }).success,
    ).toBe(true);
    expect(
      createCbsReadingSchema.safeParse({ ...base, dueOn: "2027-02-30" })
        .success,
    ).toBe(false);
  });
});

describe("M5 CSV back-fill", () => {
  const rules = [
    { id: "oil", itemName: "机油", isActive: true },
    { id: "brake", itemName: "制动液", isActive: true },
    { id: "old", itemName: "旧规则", isActive: false },
    { id: "dup1", itemName: "空滤", isActive: true },
    { id: "dup2", itemName: "空 滤", isActive: true },
  ];

  it("parses quoted fields, BOM and CRLF", () => {
    expect(parseCsv('﻿a,"b,1","say ""hi"""\r\nc,,\n')).toEqual([
      ["a", "b,1", 'say "hi"'],
      ["c", "", ""],
    ]);
    expect(parseCsv("x,y")).toEqual([["x", "y"]]);
  });

  it("previews rows with errors and duplicates", () => {
    const csv = [
      "项目,类型,日期,里程,备注",
      "机油,更换,2024-05-12,15000.0,",
      "机油,更换,2024-05-12,15000,文件内重复",
      "制动液,更换,2023,,只记得年份",
      "制动液,起算点,2022-07,,",
      "未知项目,更换,2024-01-01,,",
      "旧规则,更换,2024-01-01,,",
      "空滤,更换,2024-01-01,,",
      "机油,保养,2024-01-01,,",
      "机油,更换,2024/01/01,,",
      "机油,更换,,,",
      "机油,更换,2024-01-01,abc,",
      "机油,更换,2024-02-30,,",
      "机油,更换,2024-01-01,,,多余",
      "",
    ].join("\n");
    const preview = previewImport(csv, rules, [
      {
        ruleId: "brake",
        kind: "REPLACE",
        performedOn: "2023-01-01",
        odometerKm: null,
      },
    ]);
    const byLine = new Map(preview.rows.map((row) => [row.line, row]));

    expect(preview.rows).toHaveLength(13);
    expect(byLine.get(2)).toMatchObject({
      ruleId: "oil",
      kind: "REPLACE",
      odometerKm: "15000",
      duplicate: false,
      errors: [],
    });
    expect(byLine.get(3)).toMatchObject({ duplicate: true, errors: [] });
    expect(byLine.get(4)).toMatchObject({
      performedOn: "2023-01-01",
      datePrecision: "YEAR",
      duplicate: true,
    });
    expect(byLine.get(5)).toMatchObject({
      kind: "BASELINE",
      performedOn: "2022-07-01",
      datePrecision: "MONTH",
    });
    expect(byLine.get(6)?.errors).toContain("没有这个项目的启用规则");
    expect(byLine.get(7)?.errors).toContain("没有这个项目的启用规则");
    expect(byLine.get(8)?.errors).toContain("有多条同名规则，请先处理规则冲突");
    expect(byLine.get(9)?.errors[0]).toMatch(/类型应为/);
    expect(byLine.get(10)?.errors[0]).toMatch(/日期格式/);
    expect(byLine.get(11)?.errors).toContain("日期和里程不能都为空");
    expect(byLine.get(12)?.errors[0]).toMatch(/里程格式/);
    expect(byLine.get(13)?.errors[0]).toMatch(/日期格式/);
    expect(byLine.get(14)?.errors[0]).toMatch(/列数过多/);
    expect(preview).toMatchObject({
      errorCount: 9,
      duplicateCount: 2,
      importableCount: 2,
      tooManyRows: false,
    });
  });

  it("works without a header and refuses oversized batches", () => {
    expect(
      previewImport("机油,更换,2024-05-12,,", rules, []).rows[0]?.line,
    ).toBe(1);

    const big = Array.from(
      { length: 501 },
      (_, index) => `机油,更换,,${index + 1},`,
    ).join("\n");
    expect(previewImport(big, rules, [])).toMatchObject({
      tooManyRows: true,
      rows: [],
    });
  });
});

describe("M5 schema and migration", () => {
  const migration = readSource(
    "prisma/migrations/20261213090000_maintenance_rules/migration.sql",
  );

  it("leaves every earlier migration untouched, including M4", () => {
    const expected: Record<string, string> = {
      "20260729094500_auth_core":
        "9e4e8a1410b4584ad51c516fa0c62cbbef93c50a68406df2c187a0e65852f5de",
      "20260729230000_add_user_management_audit_actions":
        "57e5b4a84e879ac2bc8459ce4198619550fc74112db82da0989b7a954d343f27",
      "20260730013000_vehicle_2a":
        "8ce9e37f2dea7d4075b0a439032cafb43c1d0338884d76a7fb8c2b3a295eac40",
      "20260730120000_vehicle_2b_energy_records":
        "adaacaa2e7098871b252c4b88cbaaa397c6bae3b837cb9001ef4a06b7119125e",
      "20260730195000_vehicle_2b1_optional_fuel_fields":
        "94df64027a5a08d6d4792fb6506ce2d4fb205100645ae607e0a3a0d9c8fd28f1",
      "20260730223000_vehicle_2c_service_records":
        "99953d6927324ec0e995f773ee95c00eda419435cabbc23e9fa09e8eb80411a2",
      "20260805143600_vehicle_2d_service_items":
        "dd8064b4e17a203c9f05935bb102053072deedf28e1d1d2077106a059ef4d92f",
      "20261212090000_vehicle_m2_specs_observations":
        "987a87526e982e1e2027119bc0728bad42b4fe44b338c69ec943d1fa28b00805",
      "20261212150000_ai_foundation":
        "77586c370b9258c1f1b44ef3892fa097528b17d8c2bb2cd8c7f51713f7809f5c",
      "20261212230000_knowledge_base":
        "c7662362132f8e1ec1098148d4d729b3cf0711542df2c66f63a234319de7e004",
    };

    for (const [name, hash] of Object.entries(expected)) {
      const content = readSource(`prisma/migrations/${name}/migration.sql`);
      expect(createHash("sha256").update(content).digest("hex"), name).toBe(
        hash,
      );
    }
  });

  it("appends five maintenance audit actions after the existing 35", () => {
    const actions = /MODIFY `action` ENUM\(([^)]*)\)/
      .exec(migration)?.[1]
      ?.split(",")
      .map((value) => value.trim().replaceAll("'", ""));

    expect(actions).toHaveLength(40);
    expect(actions?.slice(28, 35)).toEqual([
      "ATTACHMENT_UPLOADED",
      "ATTACHMENT_DOWNLOADED",
      "ATTACHMENT_ARCHIVED",
      "DOCUMENT_CHANGED",
      "DOCUMENT_VERSION_ADDED",
      "RULE_DRAFT_CHANGED",
      "RULE_DRAFT_REVIEWED",
    ]);
    expect(actions?.slice(35)).toEqual([
      "MAINTENANCE_RULE_CHANGED",
      "MAINTENANCE_EVENT_CREATED",
      "MAINTENANCE_EVENT_CORRECTED",
      "MAINTENANCE_CBS_RECORDED",
      "MAINTENANCE_EVENTS_IMPORTED",
    ]);
  });

  it("only creates new InnoDB tables and changes nothing else", () => {
    expect(migration).not.toMatch(
      /DROP |ALTER TABLE `(?!AuditLog`|Maintenance)/,
    );
    expect(migration.match(/CREATE TABLE/g)).toHaveLength(5);
    expect(migration.match(/ENGINE=InnoDB/g)).toHaveLength(5);
    expect(migration).toContain("`performedOn` DATE NULL");
    expect(migration).toContain(
      "UNIQUE INDEX `MaintenanceRule_ruleDraftId_key`(`ruleDraftId`)",
    );
  });

  it("makes every maintenance table append-only with triggers", () => {
    const triggers = [...migration.matchAll(/CREATE TRIGGER `(\w+)`/g)].map(
      (match) => match[1],
    );
    const tables = [
      "MaintenanceRule",
      "MaintenanceRuleVersion",
      "MaintenanceEvent",
      "MaintenanceEventVersion",
      "MaintenanceCbsReading",
    ];

    expect(triggers.sort()).toEqual(
      tables
        .flatMap((table) => [
          `${table}_prevent_delete`,
          `${table}_prevent_update`,
        ])
        .sort(),
    );
    expect(migration.match(/SIGNAL SQLSTATE '45000'/g)).toHaveLength(10);
  });

  it("adds schema lines without reformatting existing models", () => {
    const schema = readSource("prisma/schema.prisma");

    expect(schema).toContain(
      "  ruleDrafts     RuleDraft[]\n  upkeepRules    MaintenanceRule[]\n  upkeepEvents   MaintenanceEvent[]\n",
    );
    expect(schema).toContain(
      "  items           ServiceItem[]\n  upkeepEvents    MaintenanceEvent[]\n",
    );
  });
});

describe("M5 structure and isolation", () => {
  const routes = [
    "src/app/api/admin/vehicles/[vehicleId]/maintenance-rules/route.ts",
    "src/app/api/admin/maintenance-rules/[ruleId]/route.ts",
    "src/app/api/admin/maintenance-events/[eventId]/route.ts",
    "src/app/api/admin/vehicles/[vehicleId]/maintenance-import/route.ts",
    "src/app/api/vehicles/[vehicleId]/maintenance-events/route.ts",
    "src/app/api/vehicles/[vehicleId]/maintenance-cbs-readings/route.ts",
  ];

  it("every maintenance route goes through the shared wrapper", () => {
    for (const route of routes) {
      const source = readSource(route);
      expect(source, route).toContain("withMaintenanceRoute");
      expect(source, route).toMatch(/adminOnly: (true|false)/);
      expect(source, route).not.toMatch(/console\.(log|info|debug)/);
      expect(source, route).not.toMatch(/getPrismaClient|prisma\./);
    }

    for (const route of routes.filter((item) => item.includes("/api/admin/"))) {
      expect(readSource(route), route).toContain("adminOnly: true");
    }

    const http = readSource("src/server/maintenance/maintenance-http.ts");
    expect(http).toContain("withKnowledgeRoute");
  });

  it("writes lock through the shared vehicle ACL and audit every change", () => {
    const management = readSource(
      "src/server/maintenance/maintenance-management.ts",
    );
    const transactions = management.match(/\$transaction\(/g)?.length ?? 0;

    expect(management.match(/lockMaintenanceActor\(/g)).toHaveLength(
      transactions,
    );
    expect(management.match(/appendAuditLog\(/g)).toHaveLength(
      transactions - 1,
    );
    expect(readSource("src/server/maintenance/maintenance-actor.ts")).toContain(
      "lockKnowledgeActor",
    );
  });

  it("the plan engine is pure and core modules do not depend on maintenance", () => {
    const engine = readSource("src/lib/maintenance-plan.ts");
    expect(engine).not.toMatch(/@\/server|new Date\(\)|Date\.now/);
    expect(readSource("src/lib/business-date.ts")).not.toMatch(/@\/server/);

    for (const root of [
      "src/server/auth",
      "src/server/db",
      "src/server/vehicles",
      "src/server/energy",
      "src/server/service-records",
      "src/server/vehicle-specs",
      "src/server/vehicle-observations",
      "src/server/ai",
      "src/server/knowledge",
    ]) {
      const full = path.resolve(process.cwd(), root);
      if (!statSync(full, { throwIfNoEntry: false })) continue;

      for (const file of listFiles(full)) {
        expect(readFileSync(file, "utf8"), file).not.toMatch(
          /@\/server\/maintenance\//,
        );
      }
    }
  });

  it("the page returns 404 for invisible vehicles and has no loading.tsx", () => {
    const page = readSource(
      "src/app/dashboard/vehicles/[vehicleId]/maintenance/page.tsx",
    );
    expect(page).toContain("notFound()");
    expect(page).toContain("requireDashboardUser");
    expect(
      statSync(
        path.resolve(
          process.cwd(),
          "src/app/dashboard/vehicles/[vehicleId]/maintenance/loading.tsx",
        ),
        {
          throwIfNoEntry: false,
        },
      ),
    ).toBeUndefined();
  });
});
