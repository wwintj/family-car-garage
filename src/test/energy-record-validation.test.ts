import { describe, expect, it } from "vitest";

import {
  correctEnergyRecordSchema,
  createEnergyRecordSchema,
} from "@/server/energy-records/energy-record-validation";

const common = {
  occurredAt: "2026-07-30T05:00:00.000Z",
  odometerKm: "12345.6",
  quantity: "45.320",
  totalCost: "360.00",
  stationName: " 示例站点 ",
  locationName: "",
  notes: null,
};

const fuel = {
  type: "FUEL",
  ...common,
  fuelGrade: " 95#汽油 ",
  isFullTank: true,
};

const charging = {
  type: "CHARGING",
  ...common,
  chargingMode: "DC",
  startSoc: 18,
  endSoc: 92,
  durationMinutes: 45,
};

describe("energy record validation", () => {
  it("accepts and normalizes valid fuel and charging records", () => {
    const parsedFuel = createEnergyRecordSchema.parse(fuel);
    const parsedCharging = createEnergyRecordSchema.parse(charging);

    expect(parsedFuel.stationName).toBe("示例站点");
    expect(parsedFuel.locationName).toBeNull();
    expect(parsedFuel.type === "FUEL" ? parsedFuel.fuelGrade : undefined).toBe(
      "95#汽油",
    );
    expect(
      parsedCharging.type === "CHARGING" ? parsedCharging.startSoc : undefined,
    ).toBe(18);
    expect(parsedFuel.occurredAt).toEqual(new Date("2026-07-30T05:00:00.000Z"));
  });

  it("normalizes omitted optional fields to null for complete snapshots", () => {
    const parsedFuel = createEnergyRecordSchema.parse({
      type: "FUEL",
      totalCost: common.totalCost,
    });
    const parsedCharging = createEnergyRecordSchema.parse({
      type: "CHARGING",
      occurredAt: common.occurredAt,
      odometerKm: common.odometerKm,
      quantity: common.quantity,
      totalCost: common.totalCost,
    });

    expect(parsedFuel.stationName).toBeNull();
    expect(parsedFuel.occurredAt).toBeNull();
    expect(parsedFuel.odometerKm).toBeNull();
    expect(parsedFuel.quantity).toBeNull();
    expect(
      parsedFuel.type === "FUEL" ? parsedFuel.isFullTank : undefined,
    ).toBeNull();
    expect(
      parsedFuel.type === "FUEL" ? parsedFuel.fuelGrade : undefined,
    ).toBeNull();
    expect(
      parsedCharging.type === "CHARGING"
        ? parsedCharging.chargingMode
        : undefined,
    ).toBeNull();
  });

  it("accepts the minimum fuel request with only total cost", () => {
    expect(
      createEnergyRecordSchema.parse({
        type: "FUEL",
        totalCost: "0",
      }),
    ).toMatchObject({
      type: "FUEL",
      occurredAt: null,
      odometerKm: null,
      quantity: null,
      totalCost: "0",
      fuelGrade: null,
      isFullTank: null,
      stationName: null,
      locationName: null,
      notes: null,
    });
  });

  it("accepts explicit nulls for optional fuel create fields", () => {
    expect(
      createEnergyRecordSchema.safeParse({
        type: "FUEL",
        occurredAt: null,
        odometerKm: null,
        quantity: null,
        totalCost: "360.00",
        fuelGrade: null,
        isFullTank: null,
        stationName: null,
        locationName: null,
        notes: null,
      }).success,
    ).toBe(true);
  });

  it.each([
    ["1e3", "45.320", "360.00"],
    ["1,000", "45.320", "360.00"],
    [" 12345.6", "45.320", "360.00"],
    ["12345.67", "45.320", "360.00"],
    ["12345.6", "45.3201", "360.00"],
    ["12345.6", "12345678", "360.00"],
    ["12345.6", "45.320", "360.001"],
    ["1234567890", "45.320", "360.00"],
  ])("rejects invalid Decimal values", (odometerKm, quantity, totalCost) => {
    expect(
      createEnergyRecordSchema.safeParse({
        ...fuel,
        odometerKm,
        quantity,
        totalCost,
      }).success,
    ).toBe(false);
  });

  it("allows zero total cost but rejects zero quantity and negative values", () => {
    expect(
      createEnergyRecordSchema.safeParse({ ...fuel, totalCost: "0" }).success,
    ).toBe(true);
    expect(
      createEnergyRecordSchema.safeParse({ ...fuel, quantity: "0" }).success,
    ).toBe(false);
    expect(
      createEnergyRecordSchema.safeParse({ ...fuel, totalCost: "-1" }).success,
    ).toBe(false);
  });

  it("still validates optional fuel Decimal values when supplied", () => {
    for (const input of [
      { ...fuel, odometerKm: "1e3" },
      { ...fuel, odometerKm: "12.34" },
      { ...fuel, quantity: "0" },
      { ...fuel, quantity: "12.3456" },
    ]) {
      expect(createEnergyRecordSchema.safeParse(input).success).toBe(false);
    }
  });

  it("requires total cost and limits custom fuel grades to 30 characters", () => {
    expect(
      createEnergyRecordSchema.safeParse({
        ...fuel,
        totalCost: undefined,
      }).success,
    ).toBe(false);
    expect(
      createEnergyRecordSchema.safeParse({
        ...fuel,
        fuelGrade: "自".repeat(31),
      }).success,
    ).toBe(false);
  });

  it("rejects extra and opposite-type fields", () => {
    expect(
      createEnergyRecordSchema.safeParse({ ...fuel, unexpected: true }).success,
    ).toBe(false);
    expect(
      createEnergyRecordSchema.safeParse({ ...fuel, startSoc: 20 }).success,
    ).toBe(false);
    expect(
      createEnergyRecordSchema.safeParse({ ...charging, isFullTank: true })
        .success,
    ).toBe(false);
  });

  it("validates SOC and charging duration", () => {
    for (const input of [
      { ...charging, startSoc: -1 },
      { ...charging, endSoc: 101 },
      { ...charging, startSoc: 80, endSoc: 20 },
      { ...charging, durationMinutes: 0 },
      { ...charging, durationMinutes: 10_081 },
      { ...charging, durationMinutes: 1.5 },
    ]) {
      expect(createEnergyRecordSchema.safeParse(input).success).toBe(false);
    }
  });

  it.each(["occurredAt", "odometerKm", "quantity", "totalCost"] as const)(
    "keeps charging %s required",
    (field) => {
      expect(
        createEnergyRecordSchema.safeParse({
          ...charging,
          [field]: undefined,
        }).success,
      ).toBe(false);
      expect(
        correctEnergyRecordSchema.safeParse({
          ...charging,
          [field]: undefined,
          correctionReason: "修正",
        }).success,
      ).toBe(false);
    },
  );

  it("rejects times more than five minutes in the future", () => {
    const future = new Date(Date.now() + 6 * 60 * 1_000).toISOString();
    expect(
      createEnergyRecordSchema.safeParse({ ...fuel, occurredAt: future })
        .success,
    ).toBe(false);
  });

  it("requires a trimmed 1-500 character correction reason", () => {
    expect(
      correctEnergyRecordSchema.safeParse({
        ...fuel,
        correctionReason: " 修正金额 ",
      }).success,
    ).toBe(true);

    for (const correctionReason of [" ", "a".repeat(501)]) {
      expect(
        correctEnergyRecordSchema.safeParse({
          ...fuel,
          correctionReason,
        }).success,
      ).toBe(false);
    }
  });

  it("allows nullable fuel correction snapshots but keeps occurredAt required", () => {
    const correction = {
      ...fuel,
      odometerKm: null,
      quantity: null,
      fuelGrade: null,
      isFullTank: null,
      stationName: null,
      locationName: null,
      notes: null,
      correctionReason: "补充资料",
    };

    expect(correctEnergyRecordSchema.safeParse(correction).success).toBe(true);
    expect(
      correctEnergyRecordSchema.safeParse({
        ...correction,
        occurredAt: null,
      }).success,
    ).toBe(false);
  });
});
