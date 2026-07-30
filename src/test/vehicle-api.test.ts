import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const createRoute = readSource("src/app/api/admin/vehicles/route.ts");
const patchRoute = readSource(
  "src/app/api/admin/vehicles/[vehicleId]/route.ts",
);
const http = readSource("src/server/vehicles/vehicle-management-http.ts");
const service = readSource("src/server/vehicles/vehicle-management.ts");
const rowLocks = readSource("src/server/db/row-locks.ts");

describe("vehicle management API contract", () => {
  it("uses NextRequest, trusted origins, admin auth, and no-store", () => {
    for (const route of [createRoute, patchRoute]) {
      expect(route).toContain("NextRequest");
      expect(route).toContain("isTrustedRequestOrigin(request)");
      expect(route).toContain("requireVehicleAdminActorSnapshot()");
      expect(route).toContain("vehicleJson(");
    }

    expect(http).toContain('"Cache-Control": "no-store"');
  });

  it("exposes only POST create and PATCH explicit actions", () => {
    expect(createRoute).toContain("export async function POST");
    expect(patchRoute).toContain("export async function PATCH");

    for (const action of ["update-profile", "set-status", "set-access"]) {
      expect(patchRoute).toContain(`"${action}"`);
    }

    expect(createRoute).not.toContain("DELETE");
    expect(patchRoute).not.toContain("DELETE");
  });

  it("maps the required status codes", () => {
    const completeLayer = [createRoute, patchRoute, http].join("\n");

    for (const status of [400, 401, 403, 404, 409, 503]) {
      expect(completeLayer).toContain(`, ${status})`);
    }
  });
});

describe("vehicle transaction safety", () => {
  it("locks and rechecks Session, User, and Vehicle rows", () => {
    expect(service).toContain(
      "await lockSessionRow(transaction, actor.sessionId)",
    );
    expect(service).toContain("await lockUserRow(transaction, actor.userId)");
    expect(service).toContain("await lockVehicleRow(transaction, vehicleId)");
    expect(service).toContain("currentSession.revokedAt !== null");
    expect(service).toContain("currentSession.expiresAt <= now");
    expect(service).toContain("!canManageVehicles(currentActor)");
    expect(service).toContain("transaction.vehicle.findUnique");
    expect(rowLocks).toContain("FROM \\`Vehicle\\`");
  });

  it("handles unique VIN or plate races through Prisma P2002", () => {
    expect(service).toContain("Prisma.PrismaClientKnownRequestError");
    expect(service).toContain('error.code === "P2002"');
    expect(service).toContain('"VEHICLE_IDENTIFIER_EXISTS"');
  });

  it("does not physically delete vehicles", () => {
    expect(service).not.toMatch(/vehicle\.delete(?:Many)?\(/);
    expect(service).toContain("status: input.status");
    expect(service).toContain(
      'archivedAt: input.status === "ARCHIVED" ? new Date() : null',
    );
  });

  it("writes the approved vehicle audit actions and safe metadata", () => {
    for (const action of [
      "VEHICLE_CREATED",
      "VEHICLE_UPDATED",
      "VEHICLE_STATUS_CHANGED",
      "VEHICLE_ACCESS_GRANTED",
      "VEHICLE_ACCESS_REVOKED",
    ]) {
      expect(service).toContain(`AuditAction.${action}`);
    }

    const updateAudit = service.slice(
      service.indexOf("action: AuditAction.VEHICLE_UPDATED"),
      service.indexOf(
        "export async function setVehicleStatus",
        service.indexOf("action: AuditAction.VEHICLE_UPDATED"),
      ),
    );
    expect(updateAudit).toContain("changedFields");
    expect(updateAudit).not.toContain("licensePlate:");
    expect(updateAudit).not.toContain("vin:");
    expect(updateAudit).not.toContain("notes:");
  });

  it("updates grants and revocations in the same transaction", () => {
    expect(service).toContain("calculateVehicleAccessChanges");
    expect(service).toContain("transaction.vehicleAccess.createMany");
    expect(service).toContain("transaction.vehicleAccess.deleteMany");
    expect(service).toContain("requestedUsers.length !== input.userIds.length");
    expect(service).toContain('user.role === "SUPER_ADMIN"');
  });
});
