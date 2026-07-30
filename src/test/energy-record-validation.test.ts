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
  fuelGrade: " 95# ",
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
      "95#",
    );
    expect(
      parsedCharging.type === "CHARGING" ? parsedCharging.startSoc : undefined,
    ).toBe(18);
    expect(parsedFuel.occurredAt).toEqual(new Date("2026-07-30T05:00:00.000Z"));
  });

  it("normalizes omitted optional fields to null for complete snapshots", () => {
    const parsedFuel = createEnergyRecordSchema.parse({
      type: "FUEL",
      occurredAt: common.occurredAt,
      odometerKm: common.odometerKm,
      quantity: common.quantity,
      totalCost: common.totalCost,
      isFullTank: false,
    });
    const parsedCharging = createEnergyRecordSchema.parse({
      type: "CHARGING",
      occurredAt: common.occurredAt,
      odometerKm: common.odometerKm,
      quantity: common.quantity,
      totalCost: common.totalCost,
    });

    expect(parsedFuel.stationName).toBeNull();
    expect(
      parsedFuel.type === "FUEL" ? parsedFuel.fuelGrade : undefined,
    ).toBeNull();
    expect(
      parsedCharging.type === "CHARGING"
        ? parsedCharging.chargingMode
        : undefined,
    ).toBeNull();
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
});
