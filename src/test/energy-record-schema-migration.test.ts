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
    "prisma/migrations/20260730120000_vehicle_2b_energy_records/migration.sql",
  ),
  "utf8",
);
const optionalFuelFieldsMigration = readFileSync(
  path.resolve(
    process.cwd(),
    "prisma/migrations/20260730195000_vehicle_2b1_optional_fuel_fields/migration.sql",
  ),
  "utf8",
);

const previousAuditActions = [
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
];

describe("Vehicle 2B energy record schema", () => {
  it("defines the record, charging, and audit enums", () => {
    expect(schema).toContain("enum EnergyRecordType {");
    expect(schema).toContain("enum ChargingMode {");

    for (const value of [
      "FUEL",
      "CHARGING",
      "AC",
      "DC",
      "ENERGY_RECORD_CREATED",
      "ENERGY_RECORD_CORRECTED",
    ]) {
      expect(schema).toContain(value);
      expect(migration).toContain(`'${value}'`);
    }
  });

  it("keeps every prior audit action in the replacement MySQL enum", () => {
    for (const action of previousAuditActions) {
      expect(migration).toContain(`'${action}'`);
    }
  });

  it("defines immutable identity and complete version snapshot models", () => {
    expect(schema).toContain("model EnergyRecord {");
    expect(schema).toContain("model EnergyRecordVersion {");

    for (const field of [
      "occurredAt",
      "odometerKm",
      "quantity",
      "totalCost",
      "stationName",
      "locationName",
      "notes",
      "fuelGrade",
      "isFullTank",
      "chargingMode",
      "startSoc",
      "endSoc",
      "durationMinutes",
      "correctionReason",
    ]) {
      expect(schema).toContain(field);
    }

    expect(schema).toContain("@db.Decimal(10, 1)");
    expect(schema).toContain("@db.Decimal(10, 3)");
    expect(schema).toContain("@db.Decimal(12, 2)");
    expect(schema).toMatch(/odometerKm\s+Decimal\?\s+@db\.Decimal\(10, 1\)/);
    expect(schema).toMatch(/quantity\s+Decimal\?\s+@db\.Decimal\(10, 3\)/);
    expect(schema).toMatch(/totalCost\s+Decimal\s+@db\.Decimal\(12, 2\)/);
    expect(schema).toMatch(/occurredAt\s+DateTime\s+@db\.DateTime\(3\)/);
    expect(schema).toContain("@@unique([energyRecordId, versionNumber])");
  });
});

describe("Vehicle 2B.1 optional fuel field migration", () => {
  it("only relaxes odometer and quantity nullability", () => {
    expect(optionalFuelFieldsMigration).toContain(
      "ALTER TABLE `EnergyRecordVersion`",
    );
    expect(optionalFuelFieldsMigration).toContain(
      "MODIFY `odometerKm` DECIMAL(10,1) NULL",
    );
    expect(optionalFuelFieldsMigration).toContain(
      "MODIFY `quantity` DECIMAL(10,3) NULL",
    );
    expect(optionalFuelFieldsMigration.match(/\bMODIFY\b/g)).toHaveLength(2);
    expect(optionalFuelFieldsMigration).not.toMatch(
      /\b(?:CREATE|DROP|DELETE|UPDATE|INSERT)\b/i,
    );
    expect(optionalFuelFieldsMigration).not.toMatch(
      /TRIGGER|FOREIGN KEY|INDEX|AuditLog|AuditAction/i,
    );
  });

  it("leaves the immutable Vehicle 2B migration contracts intact", () => {
    expect(migration.match(/CREATE TRIGGER/g)).toHaveLength(4);
    expect(migration.match(/ON DELETE RESTRICT/g)).toHaveLength(4);
    expect(migration).toContain("'ENERGY_RECORD_CREATED'");
    expect(migration).toContain("'ENERGY_RECORD_CORRECTED'");
  });
});

describe("Vehicle 2B energy record migration", () => {
  it("creates exactly the two approved tables, indexes, and RESTRICT foreign keys", () => {
    expect(migration.match(/CREATE TABLE/g)).toHaveLength(2);
    expect(migration).toContain("CREATE TABLE `EnergyRecord`");
    expect(migration).toContain("CREATE TABLE `EnergyRecordVersion`");
    expect(migration).toContain("EnergyRecord_vehicleId_type_createdAt_idx");
    expect(migration).toContain(
      "EnergyRecordVersion_energyRecordId_versionNumber_key",
    );
    expect(migration.match(/ON DELETE RESTRICT/g)).toHaveLength(4);
    expect(migration).not.toMatch(/ON DELETE (?:CASCADE|SET NULL)/i);
  });

  it("blocks updates and deletes on both immutable tables", () => {
    for (const trigger of [
      "EnergyRecord_prevent_update",
      "EnergyRecord_prevent_delete",
      "EnergyRecordVersion_prevent_update",
      "EnergyRecordVersion_prevent_delete",
    ]) {
      expect(migration).toContain(`CREATE TRIGGER \`${trigger}\``);
    }

    expect(migration.match(/SIGNAL SQLSTATE '45000'/g)).toHaveLength(4);
    expect(migration.match(/BEFORE UPDATE ON/g)).toHaveLength(2);
    expect(migration.match(/BEFORE DELETE ON/g)).toHaveLength(2);
  });

  it("does not alter prior tables except the complete AuditAction enum", () => {
    expect(migration).not.toMatch(/UPDATE\s+`[^`]+`\s+SET/i);
    expect(migration).not.toMatch(/DELETE\s+FROM/i);
    expect(migration).not.toMatch(/DROP\s+(?:TABLE|COLUMN|DATABASE)/i);
    expect(migration).not.toMatch(/ALTER TABLE `(?:User|Session|Vehicle)`/);
  });
});
