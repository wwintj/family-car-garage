import { Prisma } from "@/generated/prisma/client";
import { describe, expect, it } from "vitest";

import {
  calculateChangedServiceFields,
  canCorrectServiceRecord,
  canCreateServiceRecord,
  type ComparableServiceSnapshot,
  type ServiceActor,
} from "@/server/service-records/service-record-policy";

const actor: ServiceActor = {
  id: "member-1",
  role: "MEMBER",
  status: "ACTIVE",
  mustChangePassword: false,
};

describe("service record permissions", () => {
  it.each(["SUPER_ADMIN", "FAMILY_ADMIN", "MEMBER"] as const)(
    "allows an active initialized authorized %s to create",
    (role) => {
      expect(
        canCreateServiceRecord(
          { ...actor, role },
          { status: "ACTIVE" },
          role === "SUPER_ADMIN" ? false : true,
        ),
      ).toBe(true);
    },
  );

  it("rejects missing access, archived vehicles, disabled actors, and forced password changes", () => {
    expect(canCreateServiceRecord(actor, { status: "ACTIVE" }, false)).toBe(
      false,
    );
    expect(canCreateServiceRecord(actor, { status: "ARCHIVED" }, true)).toBe(
      false,
    );
    expect(
      canCreateServiceRecord(
        { ...actor, status: "DISABLED" },
        { status: "ACTIVE" },
        true,
      ),
    ).toBe(false);
    expect(
      canCreateServiceRecord(
        { ...actor, mustChangePassword: true },
        { status: "ACTIVE" },
        true,
      ),
    ).toBe(false);
  });

  it("only allows super admins to correct active or archived records", () => {
    const admin = { ...actor, role: "SUPER_ADMIN" as const };
    expect(canCorrectServiceRecord(admin, { status: "ACTIVE" })).toBe(true);
    expect(canCorrectServiceRecord(admin, { status: "ARCHIVED" })).toBe(true);
    expect(canCorrectServiceRecord(actor, { status: "ACTIVE" })).toBe(false);
    expect(
      canCorrectServiceRecord(
        { ...admin, mustChangePassword: true },
        { status: "ACTIVE" },
      ),
    ).toBe(false);
  });
});

describe("changed service fields", () => {
  const snapshot: ComparableServiceSnapshot = {
    type: "MAINTENANCE",
    occurredAt: new Date("2026-07-30T05:00:00.000Z"),
    odometerKm: new Prisma.Decimal("18500.0"),
    title: "更换机油",
    totalCost: new Prisma.Decimal("500.00"),
    providerName: "示例维修厂",
    locationName: null,
    description: null,
    notes: null,
  };

  it("compares Decimal values and dates without Number coercion", () => {
    expect(
      calculateChangedServiceFields(snapshot, {
        ...snapshot,
        odometerKm: new Prisma.Decimal("18500"),
        totalCost: new Prisma.Decimal("500"),
        occurredAt: new Date("2026-07-30T05:00:00.000Z"),
      }),
    ).toEqual([]);
  });

  it("tracks type changes, nullable Decimal changes, and normalized text", () => {
    expect(
      calculateChangedServiceFields(snapshot, {
        ...snapshot,
        type: "REPAIR",
        odometerKm: null,
        providerName: null,
        description: "维修详情",
      }),
    ).toEqual(["description", "odometerKm", "providerName", "type"]);
  });
});
