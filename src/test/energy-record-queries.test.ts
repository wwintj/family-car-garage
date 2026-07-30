import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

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
    expect(queries).toContain("totalCost.dividedBy(quantity)");
    expect(queries).toContain("version.totalCost.dividedBy(version.quantity)");
    expect(queries).not.toMatch(/reduce\([^)]*Number/);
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
