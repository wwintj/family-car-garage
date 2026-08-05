import { Prisma } from "@/generated/prisma/client";
import { describe, expect, it } from "vitest";

import {
  calculateChangedServiceItemFields,
  canCorrectServiceItem,
  canCreateServiceItem,
  canViewServiceItems,
  type ComparableServiceItemSnapshot,
} from "@/server/service-items/service-item-policy";

const actor = {
  id: "user-1",
  role: "MEMBER" as const,
  status: "ACTIVE" as const,
  mustChangePassword: false,
};

const snapshot: ComparableServiceItemSnapshot = {
  category: "PART",
  name: "机油滤芯",
  quantity: new Prisma.Decimal("1.000"),
  unit: "个",
  totalCost: new Prisma.Decimal("68.00"),
  source: "SELF_PURCHASED",
  brand: "曼牌",
  modelNumber: null,
  partNumber: null,
  supplierName: null,
  purchaseUrl: "https://example.com/part",
  notes: null,
};

describe("service item authorization policy", () => {
  it("lets super admins view all and ordinary users only authorized vehicles", () => {
    expect(canViewServiceItems({ role: "SUPER_ADMIN" }, false)).toBe(true);
    expect(canViewServiceItems({ role: "MEMBER" }, true)).toBe(true);
    expect(canViewServiceItems({ role: "FAMILY_ADMIN" }, false)).toBe(false);
  });

  it("allows authorized active creates and rejects archive/password/status gates", () => {
    expect(canCreateServiceItem(actor, { status: "ACTIVE" }, true)).toBe(true);
    expect(canCreateServiceItem(actor, { status: "ARCHIVED" }, true)).toBe(
      false,
    );
    expect(
      canCreateServiceItem(
        { ...actor, mustChangePassword: true },
        { status: "ACTIVE" },
        true,
      ),
    ).toBe(false);
    expect(
      canCreateServiceItem(
        { ...actor, status: "DISABLED" },
        { status: "ACTIVE" },
        true,
      ),
    ).toBe(false);
  });

  it("allows only initialized super admins to correct active or archived items", () => {
    const admin = { ...actor, role: "SUPER_ADMIN" as const };
    expect(canCorrectServiceItem(admin, { status: "ACTIVE" })).toBe(true);
    expect(canCorrectServiceItem(admin, { status: "ARCHIVED" })).toBe(true);
    expect(canCorrectServiceItem(actor, { status: "ACTIVE" })).toBe(false);
    expect(
      canCorrectServiceItem(
        { ...admin, mustChangePassword: true },
        { status: "ARCHIVED" },
      ),
    ).toBe(false);
  });
});

describe("service item changed fields", () => {
  it("treats numerically equivalent Decimals as unchanged", () => {
    expect(
      calculateChangedServiceItemFields(snapshot, {
        ...snapshot,
        quantity: new Prisma.Decimal("1"),
        totalCost: new Prisma.Decimal("68"),
      }),
    ).toEqual([]);
  });

  it("detects Decimal/null, enum, URL, and text changes without Number conversion", () => {
    expect(
      calculateChangedServiceItemFields(snapshot, {
        ...snapshot,
        category: "CONSUMABLE",
        quantity: new Prisma.Decimal("2.5"),
        totalCost: null,
        source: "SERVICE_PROVIDER",
        brand: null,
        purchaseUrl: null,
      }),
    ).toEqual([
      "brand",
      "category",
      "purchaseUrl",
      "quantity",
      "source",
      "totalCost",
    ]);
  });
});
