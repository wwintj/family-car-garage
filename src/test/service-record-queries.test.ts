import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { ServiceRecordVersionDto } from "@/lib/service-record-types";
import { summarizeServiceRecords } from "@/server/service-records/service-record-queries";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const queries = readSource(
  "src/server/service-records/service-record-queries.ts",
);
const listPage = readSource(
  "src/app/dashboard/vehicles/[vehicleId]/service/page.tsx",
);
const detailPage = readSource(
  "src/app/dashboard/vehicles/[vehicleId]/service/[recordId]/page.tsx",
);

function version(
  type: "MAINTENANCE" | "REPAIR",
  totalCost: string,
): ServiceRecordVersionDto {
  return {
    id: `${type}-${totalCost}`,
    versionNumber: 1,
    type,
    occurredAt: "2026-07-30T05:00:00.000Z",
    odometerKm: null,
    title: "项目",
    totalCost,
    providerName: null,
    locationName: null,
    description: null,
    notes: null,
    correctionReason: null,
    createdByDisplayName: "测试用户",
    createdAt: "2026-07-30T05:00:00.000Z",
  };
}

describe("service record queries and summaries", () => {
  it("sums only the supplied latest versions with Prisma Decimal", () => {
    const records = [
      { currentVersion: version("REPAIR", "650.00") },
      { currentVersion: version("MAINTENANCE", "300.00") },
      { currentVersion: version("REPAIR", "1000.00") },
    ];

    expect(summarizeServiceRecords(records, "MAINTENANCE")).toEqual({
      count: 1,
      totalCost: "300.00",
    });
    expect(summarizeServiceRecords(records, "REPAIR")).toEqual({
      count: 2,
      totalCost: "1650.00",
    });
    expect(summarizeServiceRecords(records)).toEqual({
      count: 3,
      totalCost: "1950.00",
    });
  });

  it("selects one latest version for cards and all versions for detail", () => {
    const firstQuery = queries.indexOf(
      "export async function getVehicleServicePageForUser",
    );
    const detailQuery = queries.indexOf(
      "export async function getServiceRecordForUser",
    );
    const list = queries.slice(firstQuery, detailQuery);
    const detail = queries.slice(detailQuery);

    expect(list).toContain('orderBy: { versionNumber: "desc" }');
    expect(list).toContain("take: 1");
    expect(list).toContain("maintenanceSummary:");
    expect(list).toContain("overallSummary:");
    expect(detail).toContain('orderBy: { versionNumber: "desc" }');
    expect(detail).not.toContain("take: 1,\n          },");
  });

  it("sorts by latest occurrence then Parent creation and serializes Decimal/Date", () => {
    expect(queries).toContain("Date.parse(right.currentVersion.occurredAt)");
    expect(queries).toContain("Date.parse(right.createdAt)");
    expect(queries).toContain("version.odometerKm?.toString() ?? null");
    expect(queries).toContain("version.totalCost.toString()");
    expect(queries).toContain("version.occurredAt.toISOString()");
  });

  it("applies VehicleAccess isolation and authenticated notFound pages", () => {
    expect(queries).toContain("canViewAllVehicles(actor.role)");
    expect(queries).toContain("accessGrants:");
    expect(queries).toContain("userId: actor.id");
    for (const page of [listPage, detailPage]) {
      expect(page).toContain('export const dynamic = "force-dynamic"');
      expect(page).toContain("requireDashboardUser()");
      expect(page).toContain("notFound()");
    }
  });
});
