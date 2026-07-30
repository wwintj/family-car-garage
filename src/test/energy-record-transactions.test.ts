import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const service = readSource(
  "src/server/energy-records/energy-record-management.ts",
);
const locks = readSource("src/server/db/row-locks.ts");

describe("energy record create transaction", () => {
  it("uses the approved Session, User, Vehicle, and conditional access lock order", () => {
    const baseStart = service.indexOf("async function lockAndReadBaseState");
    const accessStart = service.indexOf("async function requireCreateAccess");
    const base = service.slice(baseStart, accessStart);
    const access = service.slice(
      accessStart,
      service.indexOf("function mapVersionConflict"),
    );

    expect(base.indexOf("lockSessionRow")).toBeLessThan(
      base.indexOf("lockUserRow"),
    );
    expect(base.indexOf("lockUserRow")).toBeLessThan(
      base.indexOf("lockVehicleRow"),
    );
    expect(access).toContain('actor.role !== "SUPER_ADMIN"');
    expect(access).toContain("lockVehicleAccessRow");
    expect(access).toContain("vehicleAccess.findUnique");
    expect(locks).toContain("FROM \\`VehicleAccess\\`");
  });

  it("revalidates session, actor, vehicle status, access, and compatibility in the transaction", () => {
    for (const contract of [
      "currentSession.revokedAt !== null",
      "currentSession.expiresAt <= now",
      'currentActor.status !== "ACTIVE"',
      "currentActor.mustChangePassword",
      'vehicle.status !== "ACTIVE"',
      "isEnergyTypeCompatibleWithPowertrain",
      '"VEHICLE_NOT_FOUND"',
      '"VEHICLE_ARCHIVED"',
      '"INCOMPATIBLE_TYPE"',
    ]) {
      expect(service).toContain(contract);
    }
  });

  it("inserts parent, version 1, and safe audit metadata in one transaction", () => {
    const create = service.slice(
      service.indexOf("export async function createEnergyRecord"),
      service.indexOf("export async function correctEnergyRecord"),
    );

    expect(create).toContain("getPrismaClient().$transaction");
    expect(create).toContain("transaction.energyRecord.create");
    expect(create).toContain("transaction.energyRecordVersion.create");
    expect(create).toContain("versionNumber: 1");
    expect(create).toContain(
      "versionCreateData(input, current.actor.id, null, occurredAt)",
    );
    expect(create).toContain("AuditAction.ENERGY_RECORD_CREATED");
    expect(create).toContain("vehicleId:");
    expect(create).toContain("recordType:");
    expect(create).not.toMatch(/metadata:\s*\{[\s\S]*odometerKm:/);
    expect(create).not.toMatch(/metadata:\s*\{[\s\S]*totalCost:/);
  });

  it("uses one in-transaction server time and writes nullable fuel values safely", () => {
    const create = service.slice(
      service.indexOf("export async function createEnergyRecord"),
      service.indexOf("export async function correctEnergyRecord"),
    );

    expect(create).toContain("input.occurredAt ?? new Date()");
    expect(create).toContain("versionCreateData(input");
    expect(service).toContain("input.odometerKm === null");
    expect(service).toContain("input.quantity === null");
    expect(service).not.toContain("new Prisma.Decimal(null)");
    expect(service).not.toContain('new Prisma.Decimal("")');
  });
});

describe("energy record correction transaction", () => {
  const correction = service.slice(
    service.indexOf("export async function correctEnergyRecord"),
  );

  it("locks the parent and latest version before reading the next number", () => {
    expect(correction.indexOf("lockEnergyRecordRow")).toBeLessThan(
      correction.indexOf("energyRecord.findFirst"),
    );
    expect(correction.indexOf("lockLatestEnergyRecordVersionRow")).toBeLessThan(
      correction.indexOf("energyRecordVersion.findFirst"),
    );
    expect(locks).toContain("FROM \\`EnergyRecord\\`");
    expect(locks).toContain("FROM \\`EnergyRecordVersion\\`");
    expect(locks).toContain("ORDER BY \\`versionNumber\\` DESC");
    expect(locks).toContain("FOR UPDATE");
  });

  it("requires super admin, same vehicle and type, and appends a full snapshot", () => {
    expect(correction).toContain("canCorrectEnergyRecord");
    expect(correction).toContain("vehicleId: current.vehicle.id");
    expect(correction).toContain("record.type !== input.type");
    expect(correction).toContain("latestVersion.versionNumber + 1");
    expect(correction).toContain("versionCreateData(");
    expect(correction).toContain("input.correctionReason");
    expect(correction).not.toMatch(/energyRecord(?:Version)?\.update/);
    expect(correction).not.toMatch(/energyRecord(?:Version)?\.delete/);
    expect(correction).toContain("input.occurredAt");
  });

  it("rejects no-op corrections and maps unique version races without leaking Prisma errors", () => {
    expect(correction).toContain("calculateChangedEnergyFields");
    expect(correction).toContain('new EnergyRecordError("NO_CHANGES")');
    expect(service).toContain('error.code === "P2002"');
    expect(service).toContain('new EnergyRecordError("VERSION_CONFLICT")');
  });

  it("writes only identifiers, type, version, and changed field names to audit metadata", () => {
    const audit = correction.slice(
      correction.indexOf("AuditAction.ENERGY_RECORD_CORRECTED"),
    );

    for (const field of [
      "vehicleId",
      "recordType",
      "versionNumber",
      "changedFields",
    ]) {
      expect(audit).toContain(field);
    }

    for (const forbidden of [
      "odometerKm:",
      "quantity:",
      "totalCost:",
      "stationName:",
      "locationName:",
      "notes:",
      "correctionReason:",
    ]) {
      expect(audit).not.toContain(forbidden);
    }
  });
});
