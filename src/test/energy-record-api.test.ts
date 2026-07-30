import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const createRoute = readSource(
  "src/app/api/vehicles/[vehicleId]/energy-records/route.ts",
);
const correctionRoute = readSource(
  "src/app/api/admin/vehicles/[vehicleId]/energy-records/[recordId]/corrections/route.ts",
);
const http = readSource("src/server/energy-records/energy-record-http.ts");
const validation = readSource(
  "src/server/energy-records/energy-record-validation.ts",
);

describe("energy record API contract", () => {
  it("uses POST-only NextRequest routes with origin first and no-store responses", () => {
    for (const route of [createRoute, correctionRoute]) {
      expect(route).toContain("NextRequest");
      expect(route).toContain("export async function POST");
      expect(route.indexOf("isTrustedRequestOrigin(request)")).toBeLessThan(
        route.indexOf("requireEnergyActorSnapshot()"),
      );
      expect(route).not.toContain("export async function GET");
      expect(route).not.toContain("export async function PATCH");
      expect(route).not.toContain("export async function DELETE");
      expect(route).not.toContain("export async function PUT");
    }

    expect(http).toContain('"Cache-Control": "no-store"');
  });

  it("keeps create available to authenticated vehicle users and correction super-admin-only", () => {
    expect(createRoute).not.toContain('role !== "SUPER_ADMIN"');
    expect(correctionRoute).toContain('actor.role !== "SUPER_ADMIN"');
    expect(createRoute).toContain("createEnergyRecordSchema.safeParse");
    expect(correctionRoute).toContain("correctEnergyRecordSchema.safeParse");
  });

  it("uses strict discriminated schemas and generic parsing errors", () => {
    expect(validation).toContain('z.discriminatedUnion("type"');
    expect(validation.match(/\.strict\(\)/g)?.length).toBeGreaterThanOrEqual(4);

    for (const route of [createRoute, correctionRoute]) {
      expect(route).toContain("await request.json()");
      expect(route).toContain("请求格式不正确");
      expect(route).not.toContain("Prisma");
      expect(route).not.toContain("SQL");
    }
  });

  it("maps all approved HTTP statuses and hides unauthorized vehicles behind 404", () => {
    const complete = [createRoute, correctionRoute, http].join("\n");

    for (const status of [400, 401, 403, 404, 409, 503]) {
      expect(complete).toContain(`, ${status})`);
    }

    expect(http).toContain('"VEHICLE_NOT_FOUND"');
    expect(http).toContain('"RECORD_NOT_FOUND"');
    expect(http).toContain(", 404)");
    expect(http).not.toContain("P2002");
  });
});
