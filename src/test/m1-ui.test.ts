import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { Prisma } from "@/generated/prisma/client";
import {
  getQuickAddActions,
  QUICK_ADD_PARAM,
  resolveEnergyQuickAdd,
  resolveServiceQuickAdd,
} from "@/lib/quick-add";
import {
  buildThemeCookie,
  DEFAULT_THEME_PREFERENCE,
  parseThemePreference,
  THEME_COOKIE_NAME,
} from "@/lib/theme";

const findFirst = vi.fn();

vi.mock("@/server/db/prisma", () => ({
  getPrismaClient: () => ({ vehicle: { findFirst } }),
}));

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const globals = readSource("src/app/globals.css");
const shell = readSource("src/components/dashboard/dashboard-shell.tsx");
const bottomNav = readSource("src/components/dashboard/mobile-bottom-nav.tsx");
const quickAddDialog = readSource(
  "src/components/dashboard/quick-add-dialog.tsx",
);
const dashboardLayout = readSource("src/app/dashboard/layout.tsx");
const errorPage = readSource("src/app/dashboard/error.tsx");
const notFoundPage = readSource("src/app/dashboard/not-found.tsx");
const themeSwitcher = readSource("src/components/theme-switcher.tsx");

function cssBlock(source: string, selector: string): string {
  const start = source.indexOf(`${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  return source.slice(start, source.indexOf("}", start));
}

function declaredVariables(block: string): string[] {
  return [...block.matchAll(/(--[a-z-]+):/g)].map((match) => match[1]).sort();
}

describe("theme preference", () => {
  it("accepts only the three known preferences and defaults to system", () => {
    expect(parseThemePreference("dark")).toBe("dark");
    expect(parseThemePreference("light")).toBe("light");
    expect(parseThemePreference("system")).toBe("system");
    expect(DEFAULT_THEME_PREFERENCE).toBe("system");

    for (const value of [undefined, null, "", "Dark", "blue", "dark;x=1"]) {
      expect(parseThemePreference(value)).toBe("system");
    }
  });

  it("builds a non-sensitive, lax, root-scoped cookie that is secure on https", () => {
    expect(buildThemeCookie("dark", true)).toBe(
      `${THEME_COOKIE_NAME}=dark; Path=/; Max-Age=31536000; SameSite=Lax; Secure`,
    );
    expect(buildThemeCookie("light", false)).not.toContain("Secure");
    expect(THEME_COOKIE_NAME).not.toBe("fcg_session");
  });

  it("defines every light token for the dark and system-dark palettes", () => {
    const light = declaredVariables(cssBlock(globals, ":root"));
    const dark = declaredVariables(cssBlock(globals, '[data-theme="dark"]'));
    const systemDark = declaredVariables(
      cssBlock(globals, '  [data-theme="system"]'),
    );

    expect(light).toContain("--primary-foreground");
    expect(light).toContain("--overlay");
    expect(dark).toEqual(light);
    expect(systemDark).toEqual(light);
    expect(globals).toContain("@media (prefers-color-scheme: dark)");
  });

  it("keeps theme writes out of render and exposes an accessible radio group", () => {
    expect(themeSwitcher).toContain('role="radiogroup"');
    expect(themeSwitcher).toContain('role="radio"');
    expect(themeSwitcher).toContain("aria-checked={isSelected}");
    expect(themeSwitcher).toContain('event.key === "ArrowRight"');
    expect(themeSwitcher).toContain("function persistThemePreference");
  });
});

describe("quick add", () => {
  it("offers energy actions by powertrain and service actions for every vehicle", () => {
    const types = (
      powertrain: Parameters<typeof getQuickAddActions>[0]["powertrain"],
    ) =>
      getQuickAddActions({ id: "v1", name: "测试车", powertrain }).map(
        (action) => action.type,
      );

    // M2: every vehicle also gets the "记里程" (OBSERVATION) action last.
    expect(types("GASOLINE")).toEqual([
      "FUEL",
      "MAINTENANCE",
      "REPAIR",
      "OBSERVATION",
    ]);
    expect(types("HYBRID")).toEqual([
      "FUEL",
      "MAINTENANCE",
      "REPAIR",
      "OBSERVATION",
    ]);
    expect(types("BATTERY_ELECTRIC")).toEqual([
      "CHARGING",
      "MAINTENANCE",
      "REPAIR",
      "OBSERVATION",
    ]);
    expect(types("PLUG_IN_HYBRID")).toEqual([
      "FUEL",
      "CHARGING",
      "MAINTENANCE",
      "REPAIR",
      "OBSERVATION",
    ]);
  });

  it("links to the existing vehicle pages with an encoded id", () => {
    const actions = getQuickAddActions({
      id: "a/b",
      name: "测试车",
      powertrain: "RANGE_EXTENDED",
    });

    expect(actions.map((action) => action.href)).toEqual([
      `/dashboard/vehicles/a%2Fb/energy?${QUICK_ADD_PARAM}=FUEL`,
      `/dashboard/vehicles/a%2Fb/energy?${QUICK_ADD_PARAM}=CHARGING`,
      `/dashboard/vehicles/a%2Fb/service?${QUICK_ADD_PARAM}=MAINTENANCE`,
      `/dashboard/vehicles/a%2Fb/service?${QUICK_ADD_PARAM}=REPAIR`,
      // M2: odometer reading shortcut.
      `/dashboard/vehicles/a%2Fb/odometer?${QUICK_ADD_PARAM}=OBSERVATION`,
    ]);
  });

  it("opens an energy dialog only for active, compatible vehicles", () => {
    const active = {
      powertrain: "BATTERY_ELECTRIC",
      status: "ACTIVE",
    } as const;

    expect(resolveEnergyQuickAdd("CHARGING", active)).toBe("CHARGING");
    expect(resolveEnergyQuickAdd(["CHARGING", "FUEL"], active)).toBe(
      "CHARGING",
    );
    expect(resolveEnergyQuickAdd("FUEL", active)).toBeNull();
    expect(resolveEnergyQuickAdd("charging", active)).toBeNull();
    expect(resolveEnergyQuickAdd(undefined, active)).toBeNull();
    expect(
      resolveEnergyQuickAdd("CHARGING", { ...active, status: "ARCHIVED" }),
    ).toBeNull();
  });

  it("opens a service dialog only for active vehicles and known types", () => {
    expect(resolveServiceQuickAdd("REPAIR", { status: "ACTIVE" })).toBe(
      "REPAIR",
    );
    expect(resolveServiceQuickAdd("DELETE", { status: "ACTIVE" })).toBeNull();
    expect(
      resolveServiceQuickAdd("MAINTENANCE", { status: "ARCHIVED" }),
    ).toBeNull();
  });

  it("feeds the picker from the ACL-filtered vehicle query with minimal fields", () => {
    expect(dashboardLayout).toContain(
      "listVehiclesForUser({ id: user.id, role: user.role })",
    );
    expect(dashboardLayout).toContain('vehicle.status === "ACTIVE"');
    expect(dashboardLayout).not.toContain("licensePlate");
    expect(dashboardLayout).not.toContain("vin");
    expect(quickAddDialog).not.toContain("fetch(");
  });
});

describe("mobile shell", () => {
  it("adds a phone-only bottom navigation with quick add and menu", () => {
    expect(bottomNav).toContain('aria-label="底部导航"');
    expect(bottomNav).toContain("lg:hidden");
    expect(bottomNav).toContain("env(safe-area-inset-bottom)");
    expect(bottomNav).toContain("记一笔");
    expect(bottomNav).toContain('aria-controls="dashboard-mobile-drawer"');
    expect(bottomNav).not.toContain("/dashboard/users");
    expect(shell).toContain("<MobileBottomNav");
    expect(shell).toContain("<QuickAddDialog");
    expect(shell.match(/<ThemeSwitcher/g)).toHaveLength(2);
  });

  it("reserves space for the bottom navigation on phones only", () => {
    expect(shell).toContain("pb-[calc(6rem+env(safe-area-inset-bottom))]");
    expect(shell).toContain("lg:py-10");
  });
});

describe("dashboard route states", () => {
  it("shows a generic error with retry and never renders error details", () => {
    expect(errorPage).toContain('"use client"');
    expect(errorPage).toContain("reset()");
    expect(errorPage).toContain('role="alert"');
    expect(errorPage).not.toContain("error.message");
    expect(errorPage).not.toContain("error.stack");
  });

  it("does not distinguish missing records from records without access", () => {
    expect(notFoundPage).toContain("它可能不存在，或者你没有查看权限。");
  });

  it("has no dashboard-wide loading boundary, which would turn ACL 404s into 200", () => {
    // A loading.tsx above the vehicle pages makes Next stream the response,
    // so notFound() can no longer set the 404 status (found in M1 e2e).
    expect(
      existsSync(path.resolve(process.cwd(), "src/app/dashboard/loading.tsx")),
    ).toBe(false);
  });
});

describe("D1: service queries return plain vehicle DTOs", () => {
  const rawVersion = {
    id: "ver1",
    versionNumber: 1,
    type: "MAINTENANCE" as const,
    occurredAt: new Date("2026-12-01T02:00:00.000Z"),
    odometerKm: new Prisma.Decimal("12400.0"),
    title: "匿名保养",
    totalCost: new Prisma.Decimal("880.00"),
    providerName: null,
    locationName: null,
    description: null,
    notes: null,
    correctionReason: null,
    createdAt: new Date("2026-12-01T02:00:00.000Z"),
    createdBy: { displayName: "测试成员" },
  };
  const rawRecord = {
    id: "rec1",
    createdAt: new Date("2026-12-01T02:00:00.000Z"),
    createdBy: { displayName: "测试成员" },
    versions: [rawVersion],
    _count: { versions: 1 },
  };
  const rawVehicle = {
    id: "veh1",
    name: "测试车",
    brand: "TestBrand",
    model: "Model",
    status: "ACTIVE" as const,
  };
  const actor = { id: "u1", role: "SUPER_ADMIN" as const };

  beforeEach(() => {
    findFirst.mockReset();
  });

  function expectPlainVehicle(vehicle: unknown) {
    expect(vehicle).toEqual(rawVehicle);
    expect(Object.keys(vehicle as object).sort()).toEqual(
      ["brand", "id", "model", "name", "status"].sort(),
    );
  }

  it("getVehicleServicePageForUser", async () => {
    findFirst.mockResolvedValue({ ...rawVehicle, serviceRecords: [rawRecord] });
    const { getVehicleServicePageForUser } =
      await import("@/server/service-records/service-record-queries");

    const result = await getVehicleServicePageForUser(actor, "veh1");

    expectPlainVehicle(result?.vehicle);
    expect(result?.records[0].currentVersion.totalCost).toBe("880");
  });

  it("getServiceRecordForUser", async () => {
    findFirst.mockResolvedValue({ ...rawVehicle, serviceRecords: [rawRecord] });
    const { getServiceRecordForUser } =
      await import("@/server/service-records/service-record-queries");

    const result = await getServiceRecordForUser(actor, "veh1", "rec1");

    expectPlainVehicle(result?.vehicle);
  });

  it("getServiceItemForUser", async () => {
    findFirst.mockResolvedValue({
      ...rawVehicle,
      serviceRecords: [
        {
          id: "rec1",
          versions: [{ title: "匿名保养" }],
          items: [
            {
              id: "item1",
              createdAt: new Date("2026-12-01T02:00:00.000Z"),
              createdBy: { displayName: "测试成员" },
              versions: [
                {
                  id: "iv1",
                  versionNumber: 1,
                  category: "CONSUMABLE",
                  name: "机油",
                  quantity: new Prisma.Decimal("4.000"),
                  unit: "升",
                  totalCost: new Prisma.Decimal("320.00"),
                  source: "SELF_PURCHASED",
                  brand: null,
                  modelNumber: null,
                  partNumber: null,
                  supplierName: null,
                  purchaseUrl: null,
                  notes: null,
                  correctionReason: null,
                  createdAt: new Date("2026-12-01T02:00:00.000Z"),
                  createdBy: { displayName: "测试成员" },
                },
              ],
            },
          ],
        },
      ],
    });
    const { getServiceItemForUser } =
      await import("@/server/service-items/service-item-queries");

    const result = await getServiceItemForUser(actor, "veh1", "rec1", "item1");

    expectPlainVehicle(result?.vehicle);
  });
});
