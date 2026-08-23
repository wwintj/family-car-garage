import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const queries = readSource("src/server/vehicles/vehicle-queries.ts");
const listPage = readSource("src/app/dashboard/vehicles/page.tsx");
const detailPage = readSource(
  "src/app/dashboard/vehicles/[vehicleId]/page.tsx",
);

describe("vehicle server queries", () => {
  it("uses the approved list select and ordering", () => {
    for (const field of [
      "id",
      "name",
      "brand",
      "model",
      "modelYear",
      "licensePlate",
      "powertrain",
      "status",
      "createdAt",
    ]) {
      expect(queries).toContain(`${field}: true`);
    }

    expect(queries).toContain('orderBy: [{ status: "asc" }, { name: "asc" }]');
    expect(queries).not.toContain("passwordHash");
    expect(queries).not.toContain("tokenHash");
  });

  it("uses Shanghai for createdAt without changing purchaseDate semantics", () => {
    expect(queries).toContain(
      "createdAt: formatBusinessDate(vehicle.createdAt)",
    );
    expect(queries).toContain(
      "isoToBusinessDateTimeLocal(value.toISOString())",
    );
    expect(queries).toContain("formatDateOnly(vehicle.purchaseDate)");
  });

  it("isolates ordinary users through VehicleAccess", () => {
    expect(queries).toContain("canViewAllVehicles(actor.role)");
    expect(queries).toContain("accessGrants:");
    expect(queries).toContain("userId: actor.id");
    expect(queries).toContain("vehicleAccessGrants:");
    expect(queries).toContain('not: "SUPER_ADMIN"');
  });

  it("uses authenticated force-dynamic server pages", () => {
    for (const page of [listPage, detailPage]) {
      expect(page).toContain('export const dynamic = "force-dynamic"');
      expect(page).toContain("requireDashboardUser()");
    }

    expect(listPage).toContain("await listVehiclesForUser");
    expect(detailPage).toContain("await getVehicleForUser");
  });

  it("returns notFound for inaccessible or missing vehicles", () => {
    expect(detailPage.match(/notFound\(\)/g)).toHaveLength(2);
    expect(detailPage).not.toContain("车辆不存在");
    expect(detailPage).not.toContain("redirect(");
  });

  it("only queries access-management users for super admins", () => {
    expect(detailPage).toContain(
      'const canManage = user.role === "SUPER_ADMIN"',
    );
    expect(detailPage).toMatch(
      /const accessUsers = canManage\s+\? await listVehicleAccessUsers\(vehicle\.id\)\s+: \[\]/,
    );
  });
});
