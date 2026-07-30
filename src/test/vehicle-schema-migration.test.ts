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
    "prisma/migrations/20260730013000_vehicle_2a/migration.sql",
  ),
  "utf8",
);

const vehicleAuditActions = [
  "VEHICLE_CREATED",
  "VEHICLE_UPDATED",
  "VEHICLE_STATUS_CHANGED",
  "VEHICLE_ACCESS_GRANTED",
  "VEHICLE_ACCESS_REVOKED",
];

describe("Vehicle 2A schema", () => {
  it("defines the approved powertrain and status enums", () => {
    for (const value of [
      "GASOLINE",
      "DIESEL",
      "BATTERY_ELECTRIC",
      "PLUG_IN_HYBRID",
      "HYBRID",
      "RANGE_EXTENDED",
      "ACTIVE",
      "ARCHIVED",
    ]) {
      expect(schema).toContain(value);
    }
  });

  it("defines Vehicle and VehicleAccess with restricted relations", () => {
    expect(schema).toContain("model Vehicle {");
    expect(schema).toContain("model VehicleAccess {");
    expect(schema).toContain("licensePlate String?           @unique");
    expect(schema).toContain(
      "vin          String?           @unique @db.Char(17)",
    );
    expect(schema).toContain("@@unique([vehicleId, userId])");
    expect(schema).toContain("@@index([userId, vehicleId])");
    expect(
      schema.match(/onDelete: Restrict/g)?.length ?? 0,
    ).toBeGreaterThanOrEqual(4);
    expect(schema).toContain("vehicleAccessGrants VehicleAccess[]");
  });

  it("adds every approved vehicle audit action", () => {
    for (const action of vehicleAuditActions) {
      expect(schema).toContain(action);
      expect(migration).toContain(`'${action}'`);
    }
  });
});

describe("Vehicle 2A migration", () => {
  it("creates only the vehicle tables and related constraints", () => {
    expect(migration).toContain("CREATE TABLE `Vehicle`");
    expect(migration).toContain("CREATE TABLE `VehicleAccess`");
    expect(migration).toContain("VehicleAccess_vehicleId_fkey");
    expect(migration).toContain("VehicleAccess_userId_fkey");
    expect(migration.match(/CREATE TABLE/g)).toHaveLength(2);
  });

  it("does not mutate User, Session, or existing data", () => {
    expect(migration).not.toMatch(/ALTER TABLE `User`/);
    expect(migration).not.toMatch(/ALTER TABLE `Session`/);
    expect(migration).not.toMatch(
      /INSERT INTO|UPDATE `|DELETE FROM|TRUNCATE|DROP TABLE|DROP COLUMN/i,
    );
  });

  it("preserves unique identifiers and non-destructive archive status", () => {
    expect(migration).toContain(
      "UNIQUE INDEX `Vehicle_licensePlate_key`(`licensePlate`)",
    );
    expect(migration).toContain("UNIQUE INDEX `Vehicle_vin_key`(`vin`)");
    expect(migration).toContain(
      "`status` ENUM('ACTIVE', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE'",
    );
    expect(migration).not.toMatch(/ON DELETE CASCADE/i);
  });
});
