import { readFileSync } from "node:fs";
import path from "node:path";

import { Prisma } from "@/generated/prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({
  vehicle: { findMany: vi.fn() },
  energyRecord: { findMany: vi.fn() },
  serviceRecord: { findMany: vi.fn() },
}));

vi.mock("@/server/db/prisma", () => ({
  getPrismaClient: () => database,
}));

import {
  buildDashboardOverview,
  getDashboardOverview,
} from "@/server/dashboard/dashboard-overview";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const queries = readSource("src/server/dashboard/dashboard-overview.ts");
const page = readSource("src/app/dashboard/page.tsx");
const component = readSource("src/components/dashboard/dashboard-overview.tsx");
const navigation = readSource("src/lib/auth-navigation.ts");
const proxy = readSource("src/proxy.ts");

const now = new Date("2026-08-15T04:00:00.000Z");
const inRange = new Date("2026-07-10T00:00:00.000Z");
const earlierInRange = new Date("2026-06-10T00:00:00.000Z");
const outOfRange = new Date("2025-12-31T15:59:59.999Z");

const vehicles = [
  { id: "active", name: "日常用车", status: "ACTIVE" as const },
  { id: "archived", name: "旧车", status: "ARCHIVED" as const },
  { id: "empty", name: "备用车", status: "ACTIVE" as const },
];

function energyRecord(
  id: string,
  vehicleId: string,
  type: "FUEL" | "CHARGING",
  cost: string | null,
  occurredAt = inRange,
  quantity: string | null = "10.000",
) {
  return {
    id,
    vehicleId,
    type,
    createdAt: new Date(occurredAt.getTime() + 60_000),
    versions: [
      {
        versionNumber: 2,
        occurredAt,
        quantity: quantity === null ? null : new Prisma.Decimal(quantity),
        totalCost: cost === null ? null : new Prisma.Decimal(cost),
      },
      {
        versionNumber: 1,
        occurredAt: outOfRange,
        quantity: new Prisma.Decimal("99"),
        totalCost: new Prisma.Decimal("999"),
      },
    ],
  };
}

function serviceRecord(
  id: string,
  vehicleId: string,
  type: "MAINTENANCE" | "REPAIR",
  cost: string,
  occurredAt = inRange,
  title = "当前标题",
) {
  return {
    id,
    vehicleId,
    createdAt: new Date(occurredAt.getTime() + 60_000),
    versions: [
      {
        versionNumber: 2,
        type,
        occurredAt,
        title,
        totalCost: new Prisma.Decimal(cost),
      },
      {
        versionNumber: 1,
        type: "MAINTENANCE" as const,
        occurredAt: outOfRange,
        title: "旧标题",
        totalCost: new Prisma.Decimal("500"),
      },
    ],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  database.vehicle.findMany.mockResolvedValue(vehicles);
  database.energyRecord.findMany.mockResolvedValue([]);
  database.serviceRecord.findMany.mockResolvedValue([]);
});

describe("dashboard overview queries", () => {
  it("lets super admins query all vehicles in exactly three batch queries", async () => {
    await getDashboardOverview(
      { id: "super-admin", role: "SUPER_ADMIN" },
      "year",
      now,
    );

    expect(database.vehicle.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {} }),
    );
    expect(database.energyRecord.findMany).toHaveBeenCalledOnce();
    expect(database.serviceRecord.findMany).toHaveBeenCalledOnce();
    expect(database.energyRecord.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { vehicleId: { in: ["active", "archived", "empty"] } },
      }),
    );
  });

  it.each(["FAMILY_ADMIN", "MEMBER"] as const)(
    "filters %s vehicles and both record queries through VehicleAccess",
    async (role) => {
      await getDashboardOverview({ id: "family-user", role }, "year", now);

      const accessWhere = {
        accessGrants: { some: { userId: "family-user" } },
      };
      expect(database.vehicle.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: accessWhere }),
      );
      for (const query of [
        database.energyRecord.findMany,
        database.serviceRecord.findMany,
      ]) {
        expect(query).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({
              vehicle: { is: accessWhere },
            }),
          }),
        );
      }
    },
  );

  it("returns after the authorized vehicle query when no vehicle is visible", async () => {
    database.vehicle.findMany.mockResolvedValue([]);

    const overview = await getDashboardOverview(
      { id: "member", role: "MEMBER" },
      "year",
      now,
    );

    expect(overview.vehicles.total).toBe(0);
    expect(database.energyRecord.findMany).not.toHaveBeenCalled();
    expect(database.serviceRecord.findMany).not.toHaveBeenCalled();
  });

  it("selects only the latest version fields without ServiceItem or unsafe SQL", () => {
    expect(queries.match(/orderBy: \{ versionNumber: "desc" \}/g)).toHaveLength(
      2,
    );
    expect(queries.match(/take: 1/g)).toHaveLength(2);
    expect(queries).not.toContain("serviceItem");
    expect(queries).not.toContain("ServiceItem");
    expect(queries).not.toContain("$queryRawUnsafe");
    expect(queries).not.toContain("Number(");
    expect(queries).not.toContain("parseFloat(");
    expect(queries).not.toContain("parseInt(");
  });
});

describe("dashboard overview aggregation", () => {
  it("counts active and archived vehicles and includes both in historical costs", () => {
    const overview = buildDashboardOverview(
      vehicles,
      [
        energyRecord("fuel", "active", "FUEL", "100.00"),
        energyRecord("charge", "archived", "CHARGING", "100.00"),
      ],
      [serviceRecord("repair", "archived", "REPAIR", "650.00")],
      "year",
      now,
    );

    expect(overview.vehicles).toEqual({ total: 3, active: 2, archived: 1 });
    expect(overview.expenses).toMatchObject({
      fuel: "100.00",
      charging: "100.00",
      energyTotal: "200.00",
      maintenance: "0.00",
      repair: "650.00",
      serviceTotal: "650.00",
      grandTotal: "850.00",
    });
    expect(overview.vehicleSummaries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          vehicleId: "archived",
          status: "ARCHIVED",
          grandTotal: "750.00",
        }),
      ]),
    );
  });

  it("uses only Version 2 values, type, occurrence time, title, and cost", () => {
    const overview = buildDashboardOverview(
      vehicles,
      [energyRecord("energy-v2", "active", "FUEL", "150.00")],
      [
        serviceRecord(
          "service-v2",
          "active",
          "REPAIR",
          "650.00",
          inRange,
          "更正后的维修",
        ),
      ],
      "year",
      now,
    );

    expect(overview.expenses.energyTotal).toBe("150.00");
    expect(overview.expenses.maintenance).toBe("0.00");
    expect(overview.expenses.repair).toBe("650.00");
    expect(overview.recentServiceRecords[0]).toMatchObject({
      type: "REPAIR",
      title: "更正后的维修",
      totalCost: "650.00",
      occurredAt: inRange.toISOString(),
    });
  });

  it("excludes energy corrected from inside the year to outside the year", () => {
    const correctedOutside = energyRecord(
      "energy-corrected-outside",
      "active",
      "FUEL",
      "150.00",
      new Date("2027-01-10T00:00:00.000Z"),
    );
    correctedOutside.versions[1] = {
      versionNumber: 1,
      occurredAt: new Date("2026-06-01T00:00:00.000Z"),
      quantity: new Prisma.Decimal("10"),
      totalCost: new Prisma.Decimal("100"),
    };

    const overview = buildDashboardOverview(
      vehicles,
      [correctedOutside],
      [],
      "year",
      now,
    );

    expect(overview.expenses.energyTotal).toBe("0.00");
    expect(overview.recordCounts.fuel).toBe(0);
    expect(
      overview.vehicleSummaries.find(
        (vehicle) => vehicle.vehicleId === "active",
      )?.energyTotal,
    ).toBe("0.00");
    expect(overview.recentEnergyRecords).toEqual([]);
  });

  it("includes energy corrected from outside the year to inside exactly once", () => {
    const correctedInside = energyRecord(
      "energy-corrected-inside",
      "active",
      "FUEL",
      "150.00",
      new Date("2026-06-01T00:00:00.000Z"),
    );
    correctedInside.versions[1] = {
      versionNumber: 1,
      occurredAt: new Date("2025-12-20T00:00:00.000Z"),
      quantity: new Prisma.Decimal("10"),
      totalCost: new Prisma.Decimal("100"),
    };

    const overview = buildDashboardOverview(
      vehicles,
      [correctedInside],
      [],
      "year",
      now,
    );

    expect(overview.expenses.energyTotal).toBe("150.00");
    expect(overview.recordCounts.fuel).toBe(1);
    expect(
      overview.vehicleSummaries.find(
        (vehicle) => vehicle.vehicleId === "active",
      )?.energyTotal,
    ).toBe("150.00");
    expect(overview.recentEnergyRecords).toEqual([
      expect.objectContaining({
        recordId: "energy-corrected-inside",
        occurredAt: "2026-06-01T00:00:00.000Z",
        totalCost: "150.00",
      }),
    ]);
  });

  it("excludes service corrected from inside the year to outside the year", () => {
    const correctedOutside = serviceRecord(
      "service-corrected-outside",
      "active",
      "REPAIR",
      "650.00",
      new Date("2027-02-01T00:00:00.000Z"),
      "最新维修标题",
    );
    correctedOutside.versions[1] = {
      versionNumber: 1,
      type: "MAINTENANCE",
      occurredAt: new Date("2026-05-01T00:00:00.000Z"),
      title: "旧保养标题",
      totalCost: new Prisma.Decimal("500"),
    };

    const overview = buildDashboardOverview(
      vehicles,
      [],
      [correctedOutside],
      "year",
      now,
    );

    expect(overview.expenses.serviceTotal).toBe("0.00");
    expect(overview.recordCounts).toMatchObject({ maintenance: 0, repair: 0 });
    expect(
      overview.vehicleSummaries.find(
        (vehicle) => vehicle.vehicleId === "active",
      )?.serviceTotal,
    ).toBe("0.00");
    expect(overview.recentServiceRecords).toEqual([]);
  });

  it("includes latest service corrected into the year with its latest fields", () => {
    const correctedInside = serviceRecord(
      "service-corrected-inside",
      "active",
      "REPAIR",
      "650.00",
      new Date("2026-07-01T00:00:00.000Z"),
      "最新标题",
    );
    correctedInside.versions[1] = {
      versionNumber: 1,
      type: "MAINTENANCE",
      occurredAt: new Date("2025-12-01T00:00:00.000Z"),
      title: "旧标题",
      totalCost: new Prisma.Decimal("500"),
    };

    const overview = buildDashboardOverview(
      vehicles,
      [],
      [correctedInside],
      "year",
      now,
    );

    expect(overview.expenses).toMatchObject({
      maintenance: "0.00",
      repair: "650.00",
      serviceTotal: "650.00",
    });
    expect(overview.recordCounts).toMatchObject({ maintenance: 0, repair: 1 });
    expect(
      overview.vehicleSummaries.find(
        (vehicle) => vehicle.vehicleId === "active",
      )?.serviceTotal,
    ).toBe("650.00");
    expect(overview.recentServiceRecords).toEqual([
      expect.objectContaining({
        recordId: "service-corrected-inside",
        type: "REPAIR",
        title: "最新标题",
        occurredAt: "2026-07-01T00:00:00.000Z",
        totalCost: "650.00",
      }),
    ]);
  });

  it("uses exact Decimal addition for small, large, zero, and null costs", () => {
    const overview = buildDashboardOverview(
      vehicles,
      [
        energyRecord("zero", "active", "FUEL", "0.00"),
        energyRecord("tenth", "active", "FUEL", "0.10"),
        energyRecord("two-tenths", "active", "FUEL", "0.20"),
        energyRecord("sixty-eight", "active", "FUEL", "68.50"),
        energyRecord("large", "active", "CHARGING", "9999999999.99"),
        energyRecord("null", "active", "CHARGING", null),
      ],
      [],
      "year",
      now,
    );

    expect(overview.expenses.fuel).toBe("68.80");
    expect(new Prisma.Decimal("0.10").plus("0.20").toFixed(2)).toBe("0.30");
    expect(overview.expenses.charging).toBe("9999999999.99");
    expect(overview.expenses.grandTotal).toBe("10000000068.79");
    expect(overview.recordCounts).toMatchObject({ fuel: 4, charging: 2 });
    const displayOverview = buildDashboardOverview(
      vehicles,
      [
        energyRecord("zero", "active", "FUEL", "0.00"),
        energyRecord("null", "active", "CHARGING", null),
      ],
      [],
      "year",
      now,
    );
    expect(
      displayOverview.recentEnergyRecords.find(
        (record) => record.recordId === "zero",
      )?.totalCost,
    ).toBe("0.00");
    expect(
      displayOverview.recentEnergyRecords.find(
        (record) => record.recordId === "null",
      )?.totalCost,
    ).toBeNull();
  });

  it("excludes records outside the selected latest-version occurrence range", () => {
    const overview = buildDashboardOverview(
      vehicles,
      [
        energyRecord("inside", "active", "FUEL", "10.00", inRange),
        energyRecord("outside", "active", "FUEL", "20.00", outOfRange),
      ],
      [serviceRecord("service-outside", "active", "REPAIR", "30", outOfRange)],
      "year",
      now,
    );

    expect(overview.expenses.grandTotal).toBe("10.00");
    expect(
      overview.recentEnergyRecords.map((record) => record.recordId),
    ).toEqual(["inside"]);
    expect(overview.recentServiceRecords).toEqual([]);
  });

  it("fully excludes records whose vehicle is outside the authorized vehicle set", () => {
    const authorizedVehicles = [vehicles[0]!];
    const overview = buildDashboardOverview(
      authorizedVehicles,
      [
        energyRecord("authorized-energy", "active", "FUEL", "10"),
        energyRecord("hidden-energy", "unauthorized", "FUEL", "999"),
      ],
      [
        serviceRecord("authorized-service", "active", "REPAIR", "20"),
        serviceRecord("hidden-service", "unauthorized", "REPAIR", "999"),
      ],
      "year",
      now,
    );

    expect(overview.vehicles.total).toBe(1);
    expect(overview.expenses.grandTotal).toBe("30.00");
    expect(
      overview.vehicleSummaries.map((vehicle) => vehicle.vehicleId),
    ).toEqual(["active"]);
    expect(
      overview.recentEnergyRecords.map((record) => record.recordId),
    ).toEqual(["authorized-energy"]);
    expect(
      overview.recentServiceRecords.map((record) => record.recordId),
    ).toEqual(["authorized-service"]);
    expect(JSON.stringify(overview)).not.toContain("unauthorized");
    expect(JSON.stringify(overview)).not.toContain("999.00");
  });

  it("keeps no-record vehicles at zero and uses stable total-desc ordering", () => {
    const sortableVehicles = [
      { id: "beta", name: "Beta", status: "ACTIVE" as const },
      { id: "alpha", name: "Alpha", status: "ARCHIVED" as const },
      { id: "empty", name: "Empty", status: "ACTIVE" as const },
    ];
    const overview = buildDashboardOverview(
      sortableVehicles,
      [
        energyRecord("beta-cost", "beta", "FUEL", "20"),
        energyRecord("alpha-cost", "alpha", "FUEL", "20"),
      ],
      [],
      "all",
      now,
    );

    expect(
      overview.vehicleSummaries.map((vehicle) => vehicle.vehicleId),
    ).toEqual(["alpha", "beta", "empty"]);
    expect(overview.vehicleSummaries[2]).toMatchObject({
      energyTotal: "0.00",
      serviceTotal: "0.00",
      grandTotal: "0.00",
    });
  });

  it("limits and deterministically sorts both recent record groups", () => {
    const energy = Array.from({ length: 7 }, (_, index) =>
      energyRecord(
        `energy-${index}`,
        "active",
        "FUEL",
        `${index}`,
        new Date(earlierInRange.getTime() + index * 60_000),
      ),
    );
    const service = Array.from({ length: 7 }, (_, index) =>
      serviceRecord(
        `service-${index}`,
        "active",
        "MAINTENANCE",
        `${index}`,
        new Date(earlierInRange.getTime() + index * 60_000),
      ),
    );
    const overview = buildDashboardOverview(
      vehicles,
      energy,
      service,
      "year",
      now,
    );

    expect(overview.recentEnergyRecords).toHaveLength(5);
    expect(overview.recentServiceRecords).toHaveLength(5);
    expect(
      overview.recentEnergyRecords.map((record) => record.recordId),
    ).toEqual(["energy-6", "energy-5", "energy-4", "energy-3", "energy-2"]);
    expect(overview.recentServiceRecords[0]?.href).toBe(
      "/dashboard/vehicles/active/service/service-6",
    );
    expect(overview.recentEnergyRecords[0]?.href).toBe(
      "/dashboard/vehicles/active/energy/energy-6",
    );
  });

  it("uses parent creation time and then parent id to break occurrence ties", () => {
    const sameTime = new Date("2026-07-20T00:00:00.000Z");
    const first = energyRecord("a-record", "active", "FUEL", "1", sameTime);
    const laterCreated = energyRecord(
      "z-record",
      "active",
      "FUEL",
      "1",
      sameTime,
    );
    laterCreated.createdAt = new Date(first.createdAt.getTime() + 1);
    const sameCreated = energyRecord(
      "b-record",
      "active",
      "FUEL",
      "1",
      sameTime,
    );
    sameCreated.createdAt = first.createdAt;

    const overview = buildDashboardOverview(
      vehicles,
      [first, laterCreated, sameCreated],
      [],
      "year",
      now,
    );

    expect(
      overview.recentEnergyRecords.map((record) => record.recordId),
    ).toEqual(["z-record", "a-record", "b-record"]);
  });

  it("never receives or adds ServiceItem detail costs", () => {
    const overview = buildDashboardOverview(
      vehicles,
      [energyRecord("energy", "active", "FUEL", "200")],
      [serviceRecord("service", "active", "REPAIR", "650")],
      "year",
      now,
    );

    expect(overview.expenses.grandTotal).toBe("850.00");
    expect(JSON.stringify(overview)).not.toContain("serviceItem");
    expect(JSON.stringify(overview)).not.toContain("910.00");
  });
});

describe("dashboard overview page contract", () => {
  it("keeps the personalized page dynamic and behind the shared auth guard", () => {
    expect(page).toContain('export const dynamic = "force-dynamic"');
    expect(page).toContain("await requireDashboardUser()");
    expect(page.indexOf("await requireDashboardUser()")).toBeLessThan(
      page.indexOf("await getDashboardOverview("),
    );
    expect(page).toContain("normalizeDashboardRange");
    expect(page).not.toContain("redirect(");
  });

  it("keeps direct login on vehicles while allowing dashboard callbacks", () => {
    expect(navigation).toContain(
      'DEFAULT_AUTHENTICATED_PATH = "/dashboard/vehicles"',
    );
    expect(proxy).toContain('matcher: ["/dashboard/:path*"]');
    expect(page).not.toContain("DEFAULT_AUTHENTICATED_PATH");
  });

  it("renders all required responsive overview sections without mutations or charts", () => {
    for (const label of [
      "概览",
      "本月",
      "本年度",
      "全部",
      "车辆总数",
      "能源费用",
      "维修保养费用",
      "总支出",
      "各车辆费用汇总",
      "最近能源记录",
      "最近维修保养",
      "暂无车辆",
      "所选时间范围内暂无能源记录",
      "所选时间范围内暂无维修保养记录",
      "由能源费用和维修保养总费用组成",
    ]) {
      expect(component).toContain(label);
    }

    expect(component).toContain(
      'aria-current={isCurrent ? "page" : undefined}',
    );
    expect(component).toContain("sm:grid-cols-2 xl:grid-cols-4");
    expect(component).toContain("lg:grid-cols-2");
    expect(component).toContain("md:hidden");
    expect(component).not.toContain("新增");
    expect(component).not.toContain("编辑");
    expect(component).not.toContain("删除");
    expect(component).not.toMatch(/Chart|Recharts|chart\.js/);
    expect(component).not.toContain("ServiceItem");
  });

  it("formats both recent record groups with the dashboard business time zone", () => {
    expect(
      component.match(/formatDashboardDateTime\(record\.occurredAt\)/g),
    ).toHaveLength(2);
    expect(component).not.toContain("formatEnergyDateTime");
    expect(component).not.toContain("formatServiceDateTime");
  });
});
