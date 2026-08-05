import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const createRoute = readSource(
  "src/app/api/vehicles/[vehicleId]/service-records/[recordId]/items/route.ts",
);
const correctionRoute = readSource(
  "src/app/api/admin/vehicles/[vehicleId]/service-records/[recordId]/items/[itemId]/corrections/route.ts",
);
const http = readSource("src/server/service-items/service-item-http.ts");

describe("service item mutation APIs", () => {
  it("uses POST-only NextRequest routes with Origin as the first business gate", () => {
    for (const route of [createRoute, correctionRoute]) {
      expect(route).toContain("NextRequest");
      expect(route).toContain("export async function POST");
      expect(route.indexOf("isTrustedRequestOrigin(request)")).toBeLessThan(
        route.indexOf("requireServiceItemActorSnapshot()"),
      );
      expect(route).not.toMatch(/export async function (GET|PATCH|PUT|DELETE)/);
    }
  });

  it("uses strict schemas, complete ownership IDs, and approved success codes", () => {
    expect(createRoute).toContain("createServiceItemSchema.safeParse");
    expect(createRoute).toContain("serviceItemVehicleIdSchema");
    expect(createRoute).toContain("serviceItemRecordIdSchema");
    expect(createRoute).toContain(",\n      201,");
    expect(correctionRoute).toContain("correctServiceItemSchema.safeParse");
    expect(correctionRoute).toContain("serviceItemIdSchema");
    expect(correctionRoute).toContain('actor.role !== "SUPER_ADMIN"');
    expect(correctionRoute).toContain(",\n      200,");
  });

  it("adds no-store to every response and maps stable security statuses", () => {
    const complete = [createRoute, correctionRoute, http].join("\n");
    expect(http).toContain('"Cache-Control": "no-store"');
    for (const status of [400, 401, 403, 404, 409, 503]) {
      expect(complete).toContain(`, ${status})`);
    }
  });

  it("does not expose Prisma, SQL, trigger, or stack details", () => {
    for (const route of [createRoute, correctionRoute]) {
      expect(route).not.toContain("Prisma");
      expect(route).not.toContain("P2002");
      expect(route).not.toContain("SQLSTATE");
      expect(route).not.toContain("error.stack");
    }
  });
});
