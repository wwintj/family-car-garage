import { describe, expect, it } from "vitest";

import {
  createVehicleSchema,
  patchVehicleSchema,
} from "@/server/vehicles/vehicle-management-validation";

const validVehicle = {
  name: "家庭用车",
  brand: "示例品牌",
  model: "示例型号",
  modelYear: 2026,
  licensePlate: "沪A12345",
  vin: "LSVAA4187M2187654",
  powertrain: "HYBRID",
  color: "白色",
  purchaseDate: "2026-07-30",
  notes: "家庭日常使用",
};

describe("vehicle management validation", () => {
  it("accepts and normalizes a complete vehicle profile", () => {
    const result = createVehicleSchema.parse({
      ...validVehicle,
      vin: "lsvaa4187m2187654",
    });

    expect(result.vin).toBe("LSVAA4187M2187654");
  });

  it("rejects invalid years, dates, VINs, and extra fields", () => {
    for (const input of [
      { ...validVehicle, modelYear: 1800 },
      { ...validVehicle, purchaseDate: "2026-02-30" },
      { ...validVehicle, vin: "INVALID" },
      { ...validVehicle, status: "ARCHIVED" },
    ]) {
      expect(createVehicleSchema.safeParse(input).success).toBe(false);
    }
  });

  it("allows profile, status, and access patch actions only", () => {
    expect(
      patchVehicleSchema.safeParse({
        action: "update-profile",
        ...Object.fromEntries(
          Object.entries(validVehicle).filter(
            ([field]) => field !== "powertrain",
          ),
        ),
      }).success,
    ).toBe(true);
    expect(
      patchVehicleSchema.safeParse({
        action: "set-status",
        status: "ARCHIVED",
      }).success,
    ).toBe(true);
    expect(
      patchVehicleSchema.safeParse({
        action: "set-access",
        userIds: ["member-1", "member-2"],
      }).success,
    ).toBe(true);
    expect(
      patchVehicleSchema.safeParse({
        action: "delete",
      }).success,
    ).toBe(false);
  });

  it("rejects duplicate access users and forbidden update fields", () => {
    expect(
      patchVehicleSchema.safeParse({
        action: "set-access",
        userIds: ["member-1", "member-1"],
      }).success,
    ).toBe(false);
    expect(
      patchVehicleSchema.safeParse({
        action: "update-profile",
        ...validVehicle,
        status: "ACTIVE",
      }).success,
    ).toBe(false);
  });
});
