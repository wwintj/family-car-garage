import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const createRoute = readSource(
  "src/app/api/vehicles/[vehicleId]/service-records/route.ts",
);
const correctionRoute = readSource(
  "src/app/api/admin/vehicles/[vehicleId]/service-records/[recordId]/corrections/route.ts",
);
const http = readSource("src/server/service-records/service-record-http.ts");

describe("service record mutation APIs", () => {
  it("uses POST-only NextRequest routes with Origin first and no-store", () => {
    for (const route of [createRoute, correctionRoute]) {
      expect(route).toContain("NextRequest");
      expect(route).toContain("export async function POST");
      expect(route.indexOf("isTrustedRequestOrigin(request)")).toBeLessThan(
        route.indexOf("requireServiceActorSnapshot()"),
      );
      expect(route).not.toMatch(/export async function (GET|PATCH|PUT|DELETE)/);
    }
    expect(http).toContain('"Cache-Control": "no-store"');
  });

  it("uses strict schemas, creates with 201, and gates corrections to super admins", () => {
    expect(createRoute).toContain("createServiceRecordSchema.safeParse");
    expect(createRoute).toContain("createServiceRecord(");
    expect(createRoute).toContain(",\n      201,");
    expect(correctionRoute).toContain("correctServiceRecordSchema.safeParse");
    expect(correctionRoute).toContain('actor.role !== "SUPER_ADMIN"');
    expect(correctionRoute).toContain("correctServiceRecord(");
  });

  it("maps approved status codes without exposing database details", () => {
    const complete = [createRoute, correctionRoute, http].join("\n");

    for (const status of [400, 401, 403, 404, 409, 503]) {
      expect(complete).toContain(`, ${status})`);
    }
    expect(http).not.toContain("P2002");
    expect(createRoute).not.toContain("Prisma");
    expect(correctionRoute).not.toContain("Prisma");
    expect(createRoute).not.toContain("SQL");
    expect(correctionRoute).not.toContain("SQL");
  });
});
