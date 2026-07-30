import { describe, expect, it } from "vitest";

import {
  correctServiceRecordSchema,
  createServiceRecordSchema,
} from "@/server/service-records/service-record-validation";

const minimum = {
  type: "MAINTENANCE",
  title: " 更换机油 ",
  totalCost: "0.00",
} as const;

describe("service record validation", () => {
  it("accepts and normalizes the minimum request", () => {
    expect(createServiceRecordSchema.parse(minimum)).toMatchObject({
      type: "MAINTENANCE",
      title: "更换机油",
      totalCost: "0.00",
      occurredAt: null,
      odometerKm: null,
      providerName: null,
      locationName: null,
      description: null,
      notes: null,
    });
  });

  it.each(["type", "title", "totalCost"] as const)(
    "rejects missing required field %s",
    (field) => {
      expect(
        createServiceRecordSchema.safeParse({
          ...minimum,
          [field]: undefined,
        }).success,
      ).toBe(false);
    },
  );

  it("accepts null time, ISO offsets, zero values, and optional odometer", () => {
    expect(
      createServiceRecordSchema.safeParse({
        ...minimum,
        occurredAt: null,
        odometerKm: null,
      }).success,
    ).toBe(true);
    expect(
      createServiceRecordSchema.safeParse({
        ...minimum,
        occurredAt: "2026-07-30T13:30:00+08:00",
        odometerKm: "0",
      }).success,
    ).toBe(true);
  });

  it.each([
    ["-1", "10.00"],
    ["1.23", "10.00"],
    ["1e3", "10.00"],
    ["1,000", "10.00"],
    ["1234567890", "10.00"],
    ["1.0", "-1"],
    ["1.0", "1.001"],
    ["1.0", "1e3"],
    ["1.0", "1,000"],
    ["1.0", "12345678901"],
  ])("rejects invalid Decimal values", (odometerKm, totalCost) => {
    expect(
      createServiceRecordSchema.safeParse({
        ...minimum,
        odometerKm,
        totalCost,
      }).success,
    ).toBe(false);
  });

  it("trims optional text, converts blanks to null, and enforces limits", () => {
    const parsed = createServiceRecordSchema.parse({
      ...minimum,
      providerName: " 示例维修厂 ",
      locationName: "",
      description: " 详情 ",
      notes: " ",
    });

    expect(parsed.providerName).toBe("示例维修厂");
    expect(parsed.locationName).toBeNull();
    expect(parsed.description).toBe("详情");
    expect(parsed.notes).toBeNull();

    for (const input of [
      { ...minimum, title: "a".repeat(121) },
      { ...minimum, providerName: "a".repeat(121) },
      { ...minimum, locationName: "a".repeat(161) },
      { ...minimum, description: "a".repeat(5001) },
      { ...minimum, notes: "a".repeat(2001) },
    ]) {
      expect(createServiceRecordSchema.safeParse(input).success).toBe(false);
    }
  });

  it("rejects extra fields and serious future timestamps", () => {
    expect(
      createServiceRecordSchema.safeParse({ ...minimum, extra: true }).success,
    ).toBe(false);
    expect(
      createServiceRecordSchema.safeParse({
        ...minimum,
        occurredAt: new Date(Date.now() + 6 * 60_000).toISOString(),
      }).success,
    ).toBe(false);
  });

  it("requires a complete correction timestamp and reason", () => {
    const correction = {
      ...minimum,
      type: "REPAIR",
      occurredAt: "2026-07-30T05:00:00.000Z",
      correctionReason: " 类型修正 ",
    };

    expect(correctServiceRecordSchema.parse(correction)).toMatchObject({
      type: "REPAIR",
      correctionReason: "类型修正",
    });
    expect(
      correctServiceRecordSchema.safeParse({
        ...correction,
        occurredAt: null,
      }).success,
    ).toBe(false);
    expect(
      correctServiceRecordSchema.safeParse({
        ...correction,
        correctionReason: " ",
      }).success,
    ).toBe(false);
  });
});
