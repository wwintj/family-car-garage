import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const schema = readFileSync(
  path.resolve(process.cwd(), "prisma/schema.prisma"),
  "utf8",
);
const migration = readFileSync(
  path.resolve(
    process.cwd(),
    "prisma/migrations/20260730223000_vehicle_2c_service_records/migration.sql",
  ),
  "utf8",
);

const allAuditActions = [
  "LOGIN_SUCCESS",
  "LOGIN_FAILED",
  "LOGOUT",
  "PASSWORD_CHANGED",
  "SUPER_ADMIN_BOOTSTRAPPED",
  "SESSION_REVOKED",
  "USER_CREATED",
  "USER_UPDATED",
  "USER_STATUS_CHANGED",
  "USER_PASSWORD_RESET",
  "VEHICLE_CREATED",
  "VEHICLE_UPDATED",
  "VEHICLE_STATUS_CHANGED",
  "VEHICLE_ACCESS_GRANTED",
  "VEHICLE_ACCESS_REVOKED",
  "ENERGY_RECORD_CREATED",
  "ENERGY_RECORD_CORRECTED",
  "SERVICE_RECORD_CREATED",
  "SERVICE_RECORD_CORRECTED",
];

describe("Vehicle 2C service record schema and migration", () => {
  it("defines the approved enum, relations, and complete version snapshot", () => {
    expect(schema).toMatch(
      /enum ServiceRecordType \{\s+MAINTENANCE\s+REPAIR\s+\}/,
    );
    expect(schema).toContain("model ServiceRecord {");
    expect(schema).toContain("model ServiceRecordVersion {");
    expect(schema).toMatch(/odometerKm\s+Decimal\?\s+@db\.Decimal\(10, 1\)/);
    expect(schema).toMatch(/totalCost\s+Decimal\s+@db\.Decimal\(12, 2\)/);
    expect(schema).toMatch(/occurredAt\s+DateTime\s+@db\.DateTime\(3\)/);
    expect(schema).toMatch(/title\s+String\s+@db\.VarChar\(120\)/);
    expect(schema).toContain("@@unique([serviceRecordId, versionNumber])");
    expect(schema).toContain("serviceRecords ServiceRecord[]");
    expect(schema).toContain('@relation("ServiceRecordVersionCreator")');
  });

  it("preserves every audit action and adds only the approved values", () => {
    for (const action of allAuditActions) {
      expect(schema).toContain(action);
      expect(migration).toContain(`'${action}'`);
    }
  });

  it("creates exactly two tables with approved field types and indexes", () => {
    expect(migration.match(/CREATE TABLE/g)).toHaveLength(2);
    expect(migration).toContain("CREATE TABLE `ServiceRecord`");
    expect(migration).toContain("CREATE TABLE `ServiceRecordVersion`");
    expect(migration).toContain("`title` VARCHAR(120) NOT NULL");
    expect(migration).toContain("`totalCost` DECIMAL(12, 2) NOT NULL");
    expect(migration).toContain("`odometerKm` DECIMAL(10, 1) NULL");
    expect(migration).toContain("`occurredAt` DATETIME(3) NOT NULL");
    expect(migration).toContain(
      "ServiceRecordVersion_serviceRecordId_versionNumber_key",
    );
    expect(migration).toContain("ServiceRecordVersion_type_occurredAt_idx");
  });

  it("creates four RESTRICT/CASCADE foreign keys", () => {
    for (const key of [
      "ServiceRecord_vehicleId_fkey",
      "ServiceRecord_createdByUserId_fkey",
      "ServiceRecordVersion_serviceRecordId_fkey",
      "ServiceRecordVersion_createdByUserId_fkey",
    ]) {
      expect(migration).toContain(key);
    }
    expect(
      migration.match(/ON DELETE RESTRICT ON UPDATE CASCADE/g),
    ).toHaveLength(4);
    expect(migration).not.toMatch(/ON DELETE (?:CASCADE|SET NULL)/i);
  });

  it("creates four immutable SQLSTATE 45000 triggers", () => {
    for (const trigger of [
      "ServiceRecord_prevent_update",
      "ServiceRecord_prevent_delete",
      "ServiceRecordVersion_prevent_update",
      "ServiceRecordVersion_prevent_delete",
    ]) {
      expect(migration).toContain(`CREATE TRIGGER \`${trigger}\``);
    }
    expect(migration.match(/SIGNAL SQLSTATE '45000'/g)).toHaveLength(4);
    expect(migration.match(/BEFORE UPDATE ON/g)).toHaveLength(2);
    expect(migration.match(/BEFORE DELETE ON/g)).toHaveLength(2);
  });

  it("does not mutate data, existing business tables, or energy triggers", () => {
    expect(migration).not.toMatch(
      /^\s*(?:INSERT\s+INTO|UPDATE\s+`|DELETE\s+FROM)/im,
    );
    expect(migration).not.toMatch(/ALTER TABLE `(?:Vehicle|EnergyRecord)/);
    expect(migration).not.toContain("EnergyRecord_prevent_");
    expect(migration).not.toContain("AuditLog_prevent_");
  });
});
