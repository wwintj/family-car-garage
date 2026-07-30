import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { EnergyRecordVersionDto } from "@/lib/energy-record-types";
import { summarizeEnergyRecords } from "@/server/energy-records/energy-record-queries";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const queries = readSource(
  "src/server/energy-records/energy-record-queries.ts",
);
const listPage = readSource(
  "src/app/dashboard/vehicles/[vehicleId]/energy/page.tsx",
);
const detailPage = readSource(
  "src/app/dashboard/vehicles/[vehicleId]/energy/[recordId]/page.tsx",
);

describe("energy record server queries", () => {
  it("applies VehicleAccess in the database for ordinary users", () => {
    expect(queries).toContain("canViewAllVehicles(actor.role)");
    expect(queries).toContain("accessGrants:");
    expect(queries).toContain("userId: actor.id");
    expect(queries).toContain("...accessWhere(actor)");
    expect(queries).not.toContain("passwordHash");
    expect(queries).not.toContain("tokenHash");
  });

  it("selects only the latest list version and all detail versions in descending order", () => {
    expect(queries).toContain('orderBy: { versionNumber: "desc" }');
    expect(queries).toContain("take: 1");
    expect(queries).toContain("_count:");
    expect(queries).toContain("versions: true");
    expect(queries).toContain("record.versions.map(mapVersion)");
  });

  it("sorts list records by effective occurredAt then parent createdAt", () => {
    expect(queries).toContain("Date.parse(right.currentVersion.occurredAt)");
    expect(queries).toContain("Date.parse(right.createdAt)");
  });

  it("uses Prisma Decimal for sums, weighted prices, and per-record unit price", () => {
    expect(queries).toContain("new Prisma.Decimal(0)");
    expect(queries).toContain(".plus(");
    expect(queries).toContain("eligibleCost.dividedBy(quantity)");
    expect(queries).toContain("version.totalCost.dividedBy(version.quantity)");
    expect(queries).toContain("record.currentVersion.quantity === null");
    expect(queries).toContain("version.quantity === null");
    expect(queries).not.toMatch(/reduce\([^)]*Number/);
  });

  it("counts every record but excludes null-quantity costs from weighted price", () => {
    function version(
      quantity: string | null,
      totalCost: string,
    ): EnergyRecordVersionDto {
      return {
        id: `version-${quantity ?? "null"}`,
        versionNumber: 1,
        occurredAt: "2026-07-30T05:00:00.000Z",
        odometerKm: null,
        quantity,
        totalCost,
        unitPrice: null,
        stationName: null,
        locationName: null,
        notes: null,
        fuelGrade: null,
        isFullTank: null,
        chargingMode: null,
        startSoc: null,
        endSoc: null,
        durationMinutes: null,
        correctionReason: null,
        createdByDisplayName: "测试用户",
        createdAt: "2026-07-30T05:00:00.000Z",
      };
    }

    const summary = summarizeEnergyRecords(
      [
        { type: "FUEL", currentVersion: version("10.000", "100.00") },
        { type: "FUEL", currentVersion: version(null, "500.00") },
        { type: "FUEL", currentVersion: version("20.000", "260.00") },
      ],
      "FUEL",
    );

    expect(summary).toEqual({
      count: 3,
      quantity: "30",
      totalCost: "860.00",
      unitPrice: "12.00",
    });
    expect(
      summarizeEnergyRecords(
        [{ type: "FUEL", currentVersion: version(null, "500.00") }],
        "FUEL",
      ),
    ).toEqual({
      count: 1,
      quantity: "0",
      totalCost: "500.00",
      unitPrice: null,
    });
  });

  it("uses authenticated force-dynamic pages and notFound isolation", () => {
    for (const page of [listPage, detailPage]) {
      expect(page).toContain('export const dynamic = "force-dynamic"');
      expect(page).toContain("requireDashboardUser()");
      expect(page).toContain("notFound()");
    }

    expect(detailPage).toContain("getEnergyRecordForUser");
    expect(detailPage).toContain('user.role === "SUPER_ADMIN"');
  });
});
