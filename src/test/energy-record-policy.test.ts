import { Prisma } from "@/generated/prisma/client";
import { describe, expect, it } from "vitest";

import { isEnergyTypeCompatibleWithPowertrain } from "@/lib/energy-record-policy";
import {
  calculateChangedEnergyFields,
  canCorrectEnergyRecord,
  canCreateEnergyRecord,
  type ComparableEnergySnapshot,
  type EnergyActor,
} from "@/server/energy-records/energy-record-policy";

const activeActor: EnergyActor = {
  id: "member-1",
  role: "MEMBER",
  status: "ACTIVE",
  mustChangePassword: false,
};

const activeFuelVehicle = {
  status: "ACTIVE" as const,
  powertrain: "GASOLINE" as const,
};

describe("energy record compatibility", () => {
  it.each([
    ["GASOLINE", true, false],
    ["DIESEL", true, false],
    ["HYBRID", true, false],
    ["BATTERY_ELECTRIC", false, true],
    ["PLUG_IN_HYBRID", true, true],
    ["RANGE_EXTENDED", true, true],
  ] as const)(
    "%s supports the approved types",
    (powertrain, fuel, charging) => {
      expect(isEnergyTypeCompatibleWithPowertrain(powertrain, "FUEL")).toBe(
        fuel,
      );
      expect(isEnergyTypeCompatibleWithPowertrain(powertrain, "CHARGING")).toBe(
        charging,
      );
    },
  );
});

describe("energy record permissions", () => {
  it.each(["SUPER_ADMIN", "FAMILY_ADMIN", "MEMBER"] as const)(
    "allows an active initialized authorized %s to create",
    (role) => {
      expect(
        canCreateEnergyRecord(
          { ...activeActor, role },
          activeFuelVehicle,
          role === "SUPER_ADMIN" ? false : true,
          "FUEL",
        ),
      ).toBe(true);
    },
  );

  it("rejects missing access, disabled actors, password-change actors, archived vehicles, and incompatible types", () => {
    expect(
      canCreateEnergyRecord(activeActor, activeFuelVehicle, false, "FUEL"),
    ).toBe(false);
    expect(
      canCreateEnergyRecord(
        { ...activeActor, status: "DISABLED" },
        activeFuelVehicle,
        true,
        "FUEL",
      ),
    ).toBe(false);
    expect(
      canCreateEnergyRecord(
        { ...activeActor, mustChangePassword: true },
        activeFuelVehicle,
        true,
        "FUEL",
      ),
    ).toBe(false);
    expect(
      canCreateEnergyRecord(
        activeActor,
        { ...activeFuelVehicle, status: "ARCHIVED" },
        true,
        "FUEL",
      ),
    ).toBe(false);
    expect(
      canCreateEnergyRecord(activeActor, activeFuelVehicle, true, "CHARGING"),
    ).toBe(false);
  });

  it("only permits an active initialized super admin to correct, including archived vehicles", () => {
    const superAdmin = { ...activeActor, role: "SUPER_ADMIN" as const };

    expect(canCorrectEnergyRecord(superAdmin, { status: "ACTIVE" })).toBe(true);
    expect(canCorrectEnergyRecord(superAdmin, { status: "ARCHIVED" })).toBe(
      true,
    );
    expect(canCorrectEnergyRecord(activeActor, { status: "ACTIVE" })).toBe(
      false,
    );
    expect(
      canCorrectEnergyRecord(
        { ...superAdmin, status: "DISABLED" },
        { status: "ACTIVE" },
      ),
    ).toBe(false);
  });
});

describe("changed energy fields", () => {
  const snapshot: ComparableEnergySnapshot = {
    occurredAt: new Date("2026-07-30T05:00:00.000Z"),
    odometerKm: new Prisma.Decimal("12345.6"),
    quantity: new Prisma.Decimal("45.320"),
    totalCost: new Prisma.Decimal("360.00"),
    stationName: "示例站点",
    locationName: null,
    notes: null,
    fuelGrade: "95#",
    isFullTank: true,
    chargingMode: null,
    startSoc: null,
    endSoc: null,
    durationMinutes: null,
  };

  it("compares Decimals by value and returns stable sorted fields", () => {
    expect(
      calculateChangedEnergyFields(snapshot, {
        ...snapshot,
        quantity: new Prisma.Decimal("46.000"),
        totalCost: new Prisma.Decimal("361.00"),
        stationName: "另一站点",
      }),
    ).toEqual(["quantity", "stationName", "totalCost"]);
    expect(
      calculateChangedEnergyFields(snapshot, {
        ...snapshot,
        quantity: new Prisma.Decimal("45.32"),
        totalCost: new Prisma.Decimal("360"),
      }),
    ).toEqual([]);
  });

  it("compares nullable Decimals without coercion or null method calls", () => {
    const nullableSnapshot = {
      ...snapshot,
      odometerKm: null,
      quantity: null,
    };

    expect(
      calculateChangedEnergyFields(nullableSnapshot, {
        ...nullableSnapshot,
      }),
    ).toEqual([]);
    expect(
      calculateChangedEnergyFields(snapshot, {
        ...snapshot,
        odometerKm: null,
        quantity: null,
      }),
    ).toEqual(["odometerKm", "quantity"]);
    expect(
      calculateChangedEnergyFields(nullableSnapshot, {
        ...nullableSnapshot,
        odometerKm: new Prisma.Decimal("12345.6"),
        quantity: new Prisma.Decimal("45.320"),
      }),
    ).toEqual(["odometerKm", "quantity"]);
  });

  it("tracks standard, custom, and cleared fuel grade corrections", () => {
    expect(
      calculateChangedEnergyFields(snapshot, {
        ...snapshot,
        fuelGrade: "98#汽油",
      }),
    ).toEqual(["fuelGrade"]);
    expect(
      calculateChangedEnergyFields(snapshot, {
        ...snapshot,
        fuelGrade: "E10 95#",
      }),
    ).toEqual(["fuelGrade"]);
    expect(
      calculateChangedEnergyFields(snapshot, {
        ...snapshot,
        fuelGrade: null,
      }),
    ).toEqual(["fuelGrade"]);
  });
});
