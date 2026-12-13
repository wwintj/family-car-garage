import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  emptyEnergyRecordForm,
  energyRecordPayload,
  previewChargingEstimate,
} from "@/components/energy-records/energy-record-form-fields";
import {
  buildCostReport,
  costPerKm,
  csvCell,
  formatYuan,
  spreadPortion,
  toCsv,
  type CostEntry,
} from "@/lib/cost-report";
import {
  computeEfficiency,
  drivenDistance,
  type EfficiencyRecord,
} from "@/lib/energy-efficiency";
import {
  businessMinuteOfDay,
  estimateByBands,
  estimateByWindow,
  estimateFixed,
  pickRate,
  validateBands,
  type TariffBand,
} from "@/lib/tariff-estimate";
import type { TariffDto } from "@/lib/tariff-types";
import { Prisma } from "@/generated/prisma/client";
import { calculateChangedEnergyFields } from "@/server/energy-records/energy-record-policy";
import { createEnergyRecordSchema } from "@/server/energy-records/energy-record-validation";
import { FinanceError } from "@/server/finance/finance-errors";
import { financeErrorResponse } from "@/server/finance/finance-http";
import {
  costQuerySchema,
  createExpenseSchema,
  rateSchema,
} from "@/server/finance/finance-validation";

/**
 * Pure rules, validation and structure of M10 (energy finance): tariffs and
 * home-charging estimates, consumption intervals, the two cost bases, the
 * export, and the migration.
 */

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const M9_MIGRATION_SHA256 =
  "ba54cf2714f6b5f95f46f2d1d072810161201ced40167a02bba03e8c46f96c6d";
const migration = readSource(
  "prisma/migrations/20261218090000_energy_finance/migration.sql",
);
const schema = readSource("prisma/schema.prisma");

const PEAK_VALLEY: TariffBand[] = [
  { name: "峰", start: "08:00", end: "22:00", price: "0.6170" },
  { name: "谷", start: "22:00", end: "08:00", price: "0.3070" },
];

// ------------------------------------------------------------------ tariffs

describe("M10 tariff bands and estimates", () => {
  it("accepts a full day, including a band that crosses midnight", () => {
    expect(validateBands(PEAK_VALLEY)).toEqual([]);
    expect(
      validateBands([
        { name: "尖", start: "10:00", end: "12:00", price: "0.9" },
        { name: "峰", start: "12:00", end: "24:00", price: "0.6" },
        { name: "谷", start: "00:00", end: "10:00", price: "0.3" },
      ]),
    ).toEqual([]);
  });

  it("rejects gaps, overlaps, duplicate names, bad times and a single band", () => {
    expect(
      validateBands([
        { name: "峰", start: "08:00", end: "21:00", price: "0.6" },
        { name: "谷", start: "22:00", end: "08:00", price: "0.3" },
      ]).join(),
    ).toMatch(/24/);
    expect(
      validateBands([
        { name: "峰", start: "08:00", end: "23:00", price: "0.6" },
        { name: "谷", start: "22:00", end: "08:00", price: "0.3" },
      ]).join(),
    ).toMatch(/重叠/);
    expect(
      validateBands([
        { name: "峰", start: "08:00", end: "22:00", price: "0.6" },
        { name: "峰", start: "22:00", end: "08:00", price: "0.3" },
      ]).join(),
    ).toMatch(/重复/);
    expect(validateBands([PEAK_VALLEY[0]!]).length).toBeGreaterThan(0);
    expect(
      validateBands([
        { name: "峰", start: "8:00", end: "22:00", price: "0.6" },
        { name: "谷", start: "22:00", end: "08:00", price: "0.3" },
      ]).length,
    ).toBeGreaterThan(0);
    expect(
      validateBands([
        { name: "峰", start: "08:00", end: "22:00", price: "-1" },
        { name: "谷", start: "22:00", end: "08:00", price: "0.3" },
      ]).length,
    ).toBeGreaterThan(0);
  });

  it("prices fixed tariffs exactly, half-up to cents", () => {
    expect(estimateFixed("0.5583", "10").total).toBe("5.58");
    // 0.125 kWh x 1 = 0.125 -> 0.13 (half-up, not banker's).
    expect(estimateFixed("1", "0.125").total).toBe("0.13");
    // No float drift: 0.1 + 0.2 style inputs.
    expect(estimateFixed("0.3", "0.3").total).toBe("0.09");
  });

  it("splits a charging window by minutes across midnight (Asia/Shanghai)", () => {
    // 21:00 Shanghai = 13:00 UTC; 3 hours -> 1 h peak, 2 h valley.
    const start = new Date("2026-12-01T13:00:00.000Z");
    expect(businessMinuteOfDay(start)).toBe(21 * 60);
    const estimate = estimateByWindow(PEAK_VALLEY, start, 180, "30");
    expect(estimate.lines).toEqual([
      { name: "峰", kwh: "10.000", price: "0.6170", cost: "6.17" },
      { name: "谷", kwh: "20.000", price: "0.3070", cost: "6.14" },
    ]);
    expect(estimate.total).toBe("12.31");
  });

  it("keeps every kWh when the split does not divide evenly", () => {
    // 7 minutes peak (21:53-22:00) and 3 minutes valley of 1 kWh.
    const start = new Date("2026-12-01T13:53:00.000Z");
    const estimate = estimateByWindow(PEAK_VALLEY, start, 10, "1");
    const sum = estimate.lines.reduce(
      (total, line) => total + Number(line.kwh) * 1000,
      0,
    );
    expect(sum).toBe(1000);
    expect(estimate.lines.map((line) => line.kwh)).toEqual(["0.700", "0.300"]);
  });

  it("requires band kWh to add up to the record's quantity", () => {
    const ok = estimateByBands(
      PEAK_VALLEY,
      [
        { name: "峰", kwh: "5" },
        { name: "谷", kwh: "25" },
      ],
      "30",
    );
    // 5 x 0.617 = 3.085 -> 3.09; 25 x 0.307 = 7.675 -> 7.68 (half-up per band)
    expect(ok.ok && ok.estimate.total).toBe("10.77");
    const bad = estimateByBands(PEAK_VALLEY, [{ name: "谷", kwh: "20" }], "30");
    expect(bad.ok).toBe(false);
    expect(
      estimateByBands(PEAK_VALLEY, [{ name: "平", kwh: "30" }], "30").ok,
    ).toBe(false);
  });

  it("picks the latest effective rate; on the same date the last entered wins", () => {
    const rates = [
      {
        id: "a",
        effectiveFrom: "2026-01-01",
        createdAt: "2026-01-01T00:00:00Z",
      },
      {
        id: "b",
        effectiveFrom: "2026-07-01",
        createdAt: "2026-06-20T00:00:00Z",
      },
      {
        id: "c",
        effectiveFrom: "2026-07-01",
        createdAt: "2026-06-25T00:00:00Z",
      },
    ];
    expect(pickRate(rates, "2025-12-31")).toBeNull();
    expect(pickRate(rates, "2026-06-30")?.id).toBe("a");
    expect(pickRate(rates, "2026-07-01")?.id).toBe("c");
  });

  it("validates rate input by kind", () => {
    expect(
      rateSchema.safeParse({
        effectiveFrom: "2026-12-01",
        kind: "FIXED",
        fixedPrice: "0.5583",
      }).success,
    ).toBe(true);
    expect(
      rateSchema.safeParse({
        effectiveFrom: "2026-12-01",
        kind: "FIXED",
        fixedPrice: null,
      }).success,
    ).toBe(false);
    expect(
      rateSchema.safeParse({
        effectiveFrom: "2026-12-01",
        kind: "TIME_OF_USE",
        bands: PEAK_VALLEY,
      }).success,
    ).toBe(true);
    expect(
      rateSchema.safeParse({
        effectiveFrom: "2026-12-01",
        kind: "TIME_OF_USE",
        bands: [PEAK_VALLEY[0]],
      }).success,
    ).toBe(false);
    expect(
      rateSchema.safeParse({
        effectiveFrom: "2026-02-30",
        kind: "FIXED",
        fixedPrice: "1",
      }).success,
    ).toBe(false);
  });
});

// ------------------------------------------------------------ energy records

describe("M10 charging record fields", () => {
  const base = {
    type: "CHARGING",
    occurredAt: "2026-12-01T13:00:00.000Z",
    odometerKm: "1000.0",
    quantity: "30",
    totalCost: "0.00",
  };

  it("defaults keep pre-M10 requests meaning paid and measured", () => {
    const parsed = createEnergyRecordSchema.parse(base);
    expect(parsed).toMatchObject({
      costKind: "ACTUAL",
      chargingSite: null,
      qtyEstimated: false,
      batteryKwh: null,
      estimate: null,
    });
  });

  it("an estimate must be marked estimated, and needs its inputs", () => {
    expect(
      createEnergyRecordSchema.safeParse({
        ...base,
        estimate: { tariffId: "t1", mode: "WINDOW" },
      }).success,
    ).toBe(false);
    expect(
      createEnergyRecordSchema.safeParse({
        ...base,
        costKind: "ESTIMATED",
        estimate: { tariffId: "t1", mode: "WINDOW" },
      }).success,
    ).toBe(false); // no duration
    expect(
      createEnergyRecordSchema.safeParse({
        ...base,
        costKind: "ESTIMATED",
        durationMinutes: 180,
        estimate: { tariffId: "t1", mode: "WINDOW" },
      }).success,
    ).toBe(true);
    expect(
      createEnergyRecordSchema.safeParse({
        ...base,
        costKind: "ESTIMATED",
        estimate: { tariffId: "t1", mode: "BANDS", bandKwh: [] },
      }).success,
    ).toBe(false);
    expect(
      createEnergyRecordSchema.safeParse({ ...base, batteryKwh: "0" }).success,
    ).toBe(false);
  });

  it("the form sends the estimate and previews the same total", () => {
    const tariffs: TariffDto[] = [
      {
        id: "t1",
        name: "家充",
        notes: null,
        isArchived: false,
        usageCount: 0,
        rates: [
          {
            id: "r1",
            effectiveFrom: "2026-01-01",
            kind: "TIME_OF_USE",
            fixedPrice: null,
            bands: PEAK_VALLEY,
            note: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            createdByName: "测试",
          },
        ],
      },
    ];
    const form = {
      ...emptyEnergyRecordForm(),
      occurredAt: "2026-12-01T21:00",
      odometerKm: "1000",
      quantity: "30",
      durationMinutes: "180",
      estimateTariffId: "t1",
    };
    const preview = previewChargingEstimate(form, tariffs);
    expect(preview?.ok && preview.estimate.total).toBe("12.31");
    const payload = energyRecordPayload("CHARGING", form, "create");
    expect(payload).toMatchObject({
      costKind: "ESTIMATED",
      estimate: { tariffId: "t1", mode: "WINDOW", bandKwh: [] },
    });
    expect(
      previewChargingEstimate(
        { ...form, occurredAt: "2025-06-01T21:00" },
        tariffs,
      ),
    ).toEqual({ ok: false, issue: "这一天还没有生效的电价" });
  });

  it("older snapshots without M10 fields compare equal to the defaults", () => {
    const snapshot = {
      occurredAt: new Date("2026-12-01T13:00:00.000Z"),
      odometerKm: new Prisma.Decimal("1000.0"),
      quantity: new Prisma.Decimal("30.000"),
      totalCost: new Prisma.Decimal("10.00"),
      stationName: null,
      locationName: null,
      notes: null,
      fuelGrade: null,
      isFullTank: null,
      chargingMode: null,
      startSoc: null,
      endSoc: null,
      durationMinutes: null,
    };
    const defaults = {
      ...snapshot,
      costKind: "ACTUAL" as const,
      chargingSite: null,
      qtyEstimated: false,
      batteryKwh: null,
      tariffRateId: null,
    };
    expect(calculateChangedEnergyFields(snapshot, defaults)).toEqual([]);
    expect(
      calculateChangedEnergyFields(snapshot, {
        ...defaults,
        costKind: "ESTIMATED",
        batteryKwh: new Prisma.Decimal("28"),
      }),
    ).toEqual(["batteryKwh", "costKind"]);
  });

  it("create keeps reusing versionCreateData and applies the estimate after it", () => {
    const management = readSource(
      "src/server/energy-records/energy-record-management.ts",
    );
    expect(management).toContain(
      "...versionCreateData(input, current.actor.id, null, occurredAt),\n        ...estimateData(est),",
    );
    expect(management).toContain("...estimateData(estimate),");
    const estimation = readSource("src/server/tariffs/tariff-estimation.ts");
    expect(estimation).toContain("isArchived");
    expect(estimation).toContain("pickRate(");
  });
});

// --------------------------------------------------------------- efficiency

function fuel(
  id: string,
  day: number,
  km: string | null,
  litres: string | null,
  full: boolean | null,
): EfficiencyRecord {
  return {
    id,
    type: "FUEL",
    occurredAt: `2026-11-${String(day).padStart(2, "0")}T02:00:00.000Z`,
    createdAt: `2026-11-${String(day).padStart(2, "0")}T02:00:00.000Z`,
    odometerKm: km,
    quantity: litres,
    isFullTank: full,
    endSoc: null,
    batteryKwh: null,
    qtyEstimated: false,
  };
}

function charge(
  id: string,
  day: number,
  km: string,
  kwh: string,
  endSoc: number | null,
  battery: string | null = null,
): EfficiencyRecord {
  return {
    id,
    type: "CHARGING",
    occurredAt: `2026-11-${String(day).padStart(2, "0")}T12:00:00.000Z`,
    createdAt: `2026-11-${String(day).padStart(2, "0")}T12:00:00.000Z`,
    odometerKm: km,
    quantity: kwh,
    isFullTank: null,
    endSoc,
    batteryKwh: battery,
    qtyEstimated: false,
  };
}

describe("M10 consumption intervals", () => {
  it("uses full-to-full intervals only, including partial fills inside", () => {
    const result = computeEfficiency("GASOLINE", [
      fuel("a", 1, "1000", "40", true),
      fuel("b", 3, "1200", "10", false),
      fuel("c", 5, "1500", "30", true),
    ]);
    // 500 km, 10 + 30 L -> 8.00 L/100km
    expect(result.fuel.average).toMatchObject({
      km: "500.0",
      per100: "8.00",
    });
    expect(result.electric.applies).toBe(false);
  });

  it("drops intervals with a missing flag, missing odometer or a meter reset", () => {
    const unknownFlag = computeEfficiency("GASOLINE", [
      fuel("a", 1, "1000", "40", true),
      fuel("b", 3, "1200", "10", null),
      fuel("c", 5, "1500", "30", true),
    ]);
    expect(unknownFlag.fuel.average).toBeNull();
    expect(unknownFlag.fuel.intervals[0]?.problem).toBe("FULL_TANK_UNKNOWN");

    const missingKm = computeEfficiency("GASOLINE", [
      fuel("a", 1, null, "40", true),
      fuel("c", 5, "1500", "30", true),
    ]);
    expect(missingKm.fuel.intervals[0]?.problem).toBe("ODOMETER_MISSING");

    const reset = computeEfficiency(
      "GASOLINE",
      [fuel("a", 1, "1000", "40", true), fuel("c", 5, "300", "30", true)],
      ["2026-11-03T00:00:00.000Z"],
    );
    expect(reset.fuel.intervals[0]?.problem).toBe("ODOMETER_RESET");
    expect(reset.fuel.average).toBeNull();
  });

  it("does not split plug-in hybrids: a charge inside a fuel interval excludes it", () => {
    const result = computeEfficiency("PLUG_IN_HYBRID", [
      fuel("a", 1, "1000", "40", true),
      charge("x", 2, "1100", "10", 100),
      fuel("c", 5, "1500", "30", true),
    ]);
    expect(result.fuel.intervals[0]?.problem).toBe("MIXED_ENERGY");
    expect(result.electric.applies).toBe(false);
    expect(result.electric.notApplicableReason).toBeTruthy();
  });

  it("electric: same end SOC to same end SOC, grid and battery kept apart", () => {
    const result = computeEfficiency("BATTERY_ELECTRIC", [
      charge("a", 1, "1000", "50", 90, "45"),
      charge("b", 4, "1200", "40", 90, "36"),
      charge("c", 6, "1300", "20", 80),
    ]);
    expect(result.electric.average).toMatchObject({
      km: "200.0",
      per100: "20.00",
    });
    expect(result.electric.batteryAverage).toMatchObject({ per100: "18.00" });
  });

  it("electric: pairs any two charges with the same end SOC, without overlap", () => {
    const result = computeEfficiency("BATTERY_ELECTRIC", [
      charge("a", 1, "800", "30", 80),
      charge("b", 3, "1000", "30", 90),
      charge("c", 5, "1200", "20", 90, "18.5"),
      charge("d", 7, "1250", "5", null),
      charge("e", 9, "1400", "25", 80),
    ]);
    // b->c (200 km, 20 kWh); a->e would overlap b->c, so it is not used.
    expect(
      result.electric.intervals.map((i) => `${i.fromId}-${i.toId}`),
    ).toEqual(["b-c"]);
    expect(result.electric.average?.per100).toBe("10.00");
    expect(result.electric.batteryAverage?.per100).toBe("9.25");
  });

  it("driven distance uses the baseline reading and never returns 0 for unknown", () => {
    const readings = [
      {
        observedAt: "2026-10-31T00:00:00.000Z",
        odometerKm: "900",
        segment: 0,
        conflict: false,
      },
      {
        observedAt: "2026-11-10T00:00:00.000Z",
        odometerKm: "1100",
        segment: 0,
        conflict: false,
      },
      {
        observedAt: "2026-11-20T00:00:00.000Z",
        odometerKm: "1050",
        segment: 0,
        conflict: true,
      },
      {
        observedAt: "2026-11-25T00:00:00.000Z",
        odometerKm: "1300",
        segment: 0,
        conflict: false,
      },
    ];
    const november = drivenDistance(
      readings,
      "2026-10-31T16:00:00.000Z",
      "2026-11-30T16:00:00.000Z",
    );
    expect(november.skippedConflict).toBe(true);
    expect(november.km).not.toBeNull();
    expect(drivenDistance([], null, null).km).toBeNull();
    expect(drivenDistance(readings.slice(0, 1), null, null).km).toBeNull();
  });
});

// ------------------------------------------------------------------- report

function entry(partial: Partial<CostEntry> & Pick<CostEntry, "id">): CostEntry {
  return {
    source: "EXPENSE",
    category: "OTHER",
    vehicleId: "v1",
    title: partial.id,
    href: null,
    estimated: false,
    cash: null,
    consumption: null,
    ...partial,
  };
}

describe("M10 cost bases", () => {
  const insurance = entry({
    id: "ins",
    category: "INSURANCE",
    cash: { date: "2026-03-01", amount: "3650.00" },
    consumption: { start: "2026-03-01", end: "2027-02-28", amount: "3650.00" },
  });

  it("cash counts on the payment date; consumption spreads over coverage", () => {
    const year = { from: "2026-01-01", to: "2026-12-31" };
    expect(buildCostReport([insurance], "CASH", year).totals.actual).toBe(
      "3650.00",
    );
    // 306 of 365 days fall in 2026 -> exactly 3060.00
    expect(
      buildCostReport([insurance], "CONSUMPTION", year).totals.actual,
    ).toBe("3060.00");
    const next = buildCostReport([insurance], "CONSUMPTION", {
      from: "2027-01-01",
      to: "2027-12-31",
    });
    expect(next.totals.actual).toBe("590.00");
    expect(next.rows[0]?.fullAmount).toBe("3650.00");
  });

  it("spreads cents exactly: the parts always add up to the whole", () => {
    const parts = ["2026-01-01", "2026-01-02", "2026-01-03"].map((day) =>
      spreadPortion(BigInt(10000), "2026-01-01", "2026-01-03", day, day),
    );
    expect(parts).toEqual([BigInt(3334), BigInt(3333), BigInt(3333)]);
  });

  it("keeps estimates and unknown amounts apart (unknown is never 0)", () => {
    const report = buildCostReport(
      [
        entry({
          id: "home",
          category: "CHARGING",
          estimated: true,
          cash: { date: "2026-11-02", amount: "12.31" },
          consumption: {
            start: "2026-11-02",
            end: "2026-11-02",
            amount: "12.31",
          },
        }),
        entry({ id: "unk", cash: { date: "2026-11-03", amount: null } }),
        entry({ id: "paid", cash: { date: "2026-11-04", amount: "20.00" } }),
      ],
      "CASH",
      { from: "2026-11-01", to: "2026-11-30" },
    );
    expect(report.totals).toEqual({
      actual: "20.00",
      estimated: "12.31",
      unknownCount: 1,
    });
    expect(report.rows.find((row) => row.entryId === "unk")?.amount).toBeNull();
  });

  it("refunds are negative cash; stock use is consumption only", () => {
    const report = (basis: "CASH" | "CONSUMPTION") =>
      buildCostReport(
        [
          entry({
            id: "buy",
            source: "PURCHASE",
            category: "PARTS_PURCHASE",
            vehicleId: null,
            cash: { date: "2026-11-01", amount: "300.00" },
          }),
          entry({
            id: "refund",
            source: "REFUND",
            category: "PARTS_PURCHASE",
            vehicleId: null,
            cash: { date: "2026-11-05", amount: "-100.00" },
          }),
          entry({
            id: "use",
            source: "STOCK",
            category: "STOCK_USE",
            consumption: {
              start: "2026-11-10",
              end: "2026-11-10",
              amount: "150.00",
            },
          }),
        ],
        basis,
        { from: "2026-11-01", to: "2026-11-30" },
      ).totals.actual;
    expect(report("CASH")).toBe("200.00");
    expect(report("CONSUMPTION")).toBe("150.00");
  });

  it("cost per km is exact and unknown without distance", () => {
    expect(costPerKm("100.00", "250.0")).toBe("0.40");
    expect(costPerKm("100.00", null)).toBeNull();
    expect(costPerKm("100.00", "0.0")).toBeNull();
  });

  it("formats yuan without floats", () => {
    expect(formatYuan("1234567.5")).toBe("¥1,234,567.50");
    expect(formatYuan("-100.00")).toBe("-¥100.00");
    expect(formatYuan(null)).toBe("未知");
  });
});

// ------------------------------------------------------------------- export

describe("M10 export", () => {
  it("neutralises spreadsheet formulas but keeps plain numbers", () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell("+1+1")).toBe("'+1+1");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("-100.00")).toBe("-100.00");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(toCsv([["x"]]).startsWith("﻿")).toBe(true);
  });

  it("runs behind the session and vehicle ACL and is audited", () => {
    const route = readSource("src/app/api/costs/export/route.ts");
    expect(route).toContain("withKnowledgeRoute");
    expect(route).toContain("readOnly: true");
    expect(route).toContain('action: "COST_EXPORTED"');
    expect(route).toContain('"Cache-Control": "no-store"');
    const queries = readSource("src/server/costs/cost-queries.ts");
    expect(queries).toContain("knowledgeVehicleWhere(viewer)");
    expect(queries).toContain("visible.has(vehicleId)");
  });

  it("falls back to safe defaults on bad query strings", () => {
    expect(
      costQuerySchema.parse({
        basis: "DROP",
        year: "1' OR 1",
        month: "13",
        vehicleId: "../x",
      }),
    ).toEqual({ basis: "CASH", year: null, month: null, vehicleId: null });
    expect(
      costQuerySchema.parse({
        basis: "CONSUMPTION",
        year: "all",
        month: null,
        vehicleId: null,
      }).year,
    ).toBe("all");
  });
});

// ---------------------------------------------------------------- expenses

describe("M10 other expenses", () => {
  const fields = {
    category: "INSURANCE",
    title: "商业险",
    amount: "3650",
    occurredOn: "2026-03-01",
    coverageStart: "2026-03-01",
    coverageEnd: "2027-02-28",
  };

  it("accepts unknown amounts and requires paired, ordered coverage", () => {
    expect(createExpenseSchema.safeParse({ fields }).success).toBe(true);
    expect(
      createExpenseSchema.safeParse({ fields: { ...fields, amount: null } })
        .success,
    ).toBe(true);
    expect(
      createExpenseSchema.safeParse({
        fields: { ...fields, coverageEnd: null },
      }).success,
    ).toBe(false);
    expect(
      createExpenseSchema.safeParse({
        fields: { ...fields, coverageEnd: "2026-02-01" },
      }).success,
    ).toBe(false);
    expect(
      createExpenseSchema.safeParse({ fields: { ...fields, amount: "-1" } })
        .success,
    ).toBe(false);
    expect(
      createExpenseSchema.safeParse({
        fields: { ...fields, vehicleId: "other" },
      }).success,
    ).toBe(false);
  });

  it("members create; only super admins correct, void or manage tariffs", () => {
    const route = (file: string) => readSource(`src/app/api/${file}`);
    expect(route("vehicles/[vehicleId]/expenses/route.ts")).toContain(
      "adminOnly: false",
    );
    for (const file of [
      "vehicles/[vehicleId]/expenses/[expenseId]/route.ts",
      "vehicles/[vehicleId]/expenses/[expenseId]/void/route.ts",
      "tariffs/route.ts",
      "tariffs/[tariffId]/route.ts",
      "tariffs/[tariffId]/rates/route.ts",
    ]) {
      expect(route(file), file).toContain("adminOnly: true");
    }
    const management = readSource("src/server/expenses/expense-management.ts");
    expect(management).toContain("requireActiveVehicle: true");
    expect(management).toContain("ATTACHMENT_NOT_USABLE");
    expect(management).toContain("FOR UPDATE");
  });

  it("maps finance errors to Chinese messages", async () => {
    const response = financeErrorResponse(new FinanceError("ALREADY_VOIDED"));
    expect(response?.status).toBe(409);
    expect(await response?.json()).toMatchObject({ code: "ALREADY_VOIDED" });
    expect(financeErrorResponse(new Error("x"))).toBeNull();
  });
});

// -------------------------------------------------------------- UI wiring

describe("M10 pages and navigation", () => {
  it("adds the cost centre to navigation and links the old dashboard basis (C5)", () => {
    expect(
      readSource("src/components/dashboard/dashboard-shell.tsx"),
    ).toContain('href: "/dashboard/costs"');
    const overview = readSource(
      "src/components/dashboard/dashboard-overview.tsx",
    );
    expect(overview).toContain("口径说明");
    expect(overview).toContain('href="/dashboard/costs"');
    expect(readSource("src/components/vehicles/vehicle-detail.tsx")).toContain(
      "/expenses`",
    );
  });

  it("pages are dynamic, authenticated and 404 for hidden vehicles", () => {
    for (const file of [
      "src/app/dashboard/costs/page.tsx",
      "src/app/dashboard/costs/tariffs/page.tsx",
      "src/app/dashboard/vehicles/[vehicleId]/expenses/page.tsx",
    ]) {
      const page = readSource(file);
      expect(page, file).toContain('export const dynamic = "force-dynamic"');
      expect(page, file).toContain("requireDashboardUser()");
    }
    expect(
      readSource("src/app/dashboard/vehicles/[vehicleId]/expenses/page.tsx"),
    ).toContain("notFound()");
    // The cost centre is a server component: no client constants imported.
    expect(readSource("src/components/costs/cost-center.tsx")).not.toContain(
      '"use client"',
    );
    expect(readSource("src/components/costs/cost-center.tsx")).not.toContain(
      "inventory-shared",
    );
  });
});

// --------------------------------------------------------------- migration

describe("M10 schema and migration", () => {
  it("leaves the M9 migration untouched and appends one", () => {
    const content = readSource(
      "prisma/migrations/20261217090000_mods_warranty/migration.sql",
    );
    expect(createHash("sha256").update(content).digest("hex")).toBe(
      M9_MIGRATION_SHA256,
    );
    const names = readdirSync("prisma/migrations").filter((name) =>
      /^\d/.test(name),
    );
    // M11 appended copilot after energy_finance, M12 notify_channels.
    expect(names).toHaveLength(19);
    expect(names.at(-4)).toBe("20261218090000_energy_finance");
  });

  it("appends four audit actions after the existing 57", () => {
    const actions = /MODIFY `action` ENUM\(([^)]*)\)/
      .exec(migration)?.[1]
      ?.split(",")
      .map((value) => value.trim().replaceAll("'", ""));
    expect(actions).toHaveLength(61);
    expect(actions?.slice(57)).toEqual([
      "ELECTRICITY_TARIFF_CHANGED",
      "VEHICLE_EXPENSE_CREATED",
      "VEHICLE_EXPENSE_CORRECTED",
      "COST_EXPORTED",
    ]);
  });

  it("creates four InnoDB tables with checks and append-only triggers", () => {
    expect(migration.match(/CREATE TABLE/g)).toHaveLength(4);
    expect(migration.match(/ENGINE=InnoDB/g)).toHaveLength(4);
    expect(migration.match(/CHECK \(/g)).toHaveLength(8);
    expect(migration.match(/CREATE TRIGGER/g)).toHaveLength(8);
    for (const name of [
      "Tariff_guard_update",
      "Tariff_prevent_delete",
      "TariffRate_prevent_update",
      "TariffRate_prevent_delete",
      "VehicleExpense_prevent_update",
      "VehicleExpense_prevent_delete",
      "VehicleExpenseVersion_prevent_update",
      "VehicleExpenseVersion_prevent_delete",
    ]) {
      expect(migration).toContain(`\`${name}\``);
    }
  });

  it("keeps totalCost required and only adds nullable or defaulted columns", () => {
    expect(schema).toContain(
      "totalCost        Decimal       @db.Decimal(12, 2)",
    );
    const alter = migration.slice(
      migration.indexOf("ALTER TABLE `EnergyRecordVersion`"),
    );
    expect(alter).toContain("DEFAULT 'ACTUAL'");
    expect(alter).toContain("`qtyEstimated` BOOLEAN NOT NULL DEFAULT false");
    expect(migration).not.toMatch(/DROP (TABLE|COLUMN)/);
  });
});
