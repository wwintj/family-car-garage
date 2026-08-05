import { createHash } from "node:crypto";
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
    "prisma/migrations/20260805143600_vehicle_2d_service_items/migration.sql",
  ),
  "utf8",
);
const oldMigrationPaths = [
  "20260729094500_auth_core",
  "20260729230000_add_user_management_audit_actions",
  "20260730013000_vehicle_2a",
  "20260730120000_vehicle_2b_energy_records",
  "20260730195000_vehicle_2b1_optional_fuel_fields",
  "20260730223000_vehicle_2c_service_records",
];
const oldMigrationHashes = [
  "9e4e8a1410b4584ad51c516fa0c62cbbef93c50a68406df2c187a0e65852f5de",
  "57e5b4a84e879ac2bc8459ce4198619550fc74112db82da0989b7a954d343f27",
  "8ce9e37f2dea7d4075b0a439032cafb43c1d0338884d76a7fb8c2b3a295eac40",
  "adaacaa2e7098871b252c4b88cbaaa397c6bae3b837cb9001ef4a06b7119125e",
  "94df64027a5a08d6d4792fb6506ce2d4fb205100645ae607e0a3a0d9c8fd28f1",
  "99953d6927324ec0e995f773ee95c00eda419435cabbc23e9fa09e8eb80411a2",
];
const oldAuditActions = [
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

describe("Vehicle 2D service item schema and migration", () => {
  it("defines both enums and immutable Parent/Version relations", () => {
    expect(schema).toMatch(
      /enum ServiceItemCategory \{\s+PART\s+CONSUMABLE\s+\}/,
    );
    expect(schema).toMatch(
      /enum ServiceItemSource \{\s+SERVICE_PROVIDER\s+SELF_PURCHASED\s+UNKNOWN\s+\}/,
    );
    expect(schema).toContain("model ServiceItem {");
    expect(schema).toContain("model ServiceItemVersion {");
    expect(schema).toContain("items           ServiceItem[]");
    expect(schema).toContain('@relation("ServiceItemCreator")');
    expect(schema).toContain('@relation("ServiceItemVersionCreator")');
  });

  it("uses approved field types and nullability", () => {
    expect(schema).toMatch(/quantity\s+Decimal\s+@db\.Decimal\(10, 3\)/);
    expect(schema).toMatch(/totalCost\s+Decimal\?\s+@db\.Decimal\(12, 2\)/);
    expect(schema).toMatch(/name\s+String\s+@db\.VarChar\(120\)/);
    expect(schema).toMatch(/unit\s+String\s+@db\.VarChar\(20\)/);
    expect(schema).toMatch(/purchaseUrl\s+String\?\s+@db\.VarChar\(2048\)/);
    expect(schema).toMatch(/correctionReason\s+String\?\s+@db\.VarChar\(500\)/);
  });

  it("preserves all 19 audit actions and appends the two approved actions", () => {
    for (const action of [
      ...oldAuditActions,
      "SERVICE_ITEM_CREATED",
      "SERVICE_ITEM_CORRECTED",
    ]) {
      expect(schema).toContain(action);
      expect(migration).toContain(`'${action}'`);
    }
    expect(migration.match(/^\s*'[A-Z_]+'/gm)).toHaveLength(21);
  });

  it("creates exactly two tables with three and five indexes", () => {
    expect(migration.match(/CREATE TABLE/g)).toHaveLength(2);
    expect(migration).toContain("`quantity` DECIMAL(10, 3) NOT NULL");
    expect(migration).toContain("`totalCost` DECIMAL(12, 2) NULL");
    expect(migration).toContain("`purchaseUrl` VARCHAR(2048) NULL");
    expect(migration).toContain(
      "ServiceItemVersion_serviceItemId_versionNumber_key",
    );
    expect(migration.match(/(?:UNIQUE )?INDEX `ServiceItem_/g)).toHaveLength(2);
    expect(
      migration.match(/(?:UNIQUE )?INDEX `ServiceItemVersion_/g),
    ).toHaveLength(4);
  });

  it("creates four RESTRICT/CASCADE foreign keys and immutable triggers", () => {
    expect(
      migration.match(/ON DELETE RESTRICT ON UPDATE CASCADE/g),
    ).toHaveLength(4);
    expect(migration).not.toMatch(/ON DELETE (?:CASCADE|SET NULL)/i);
    expect(migration.match(/SIGNAL SQLSTATE '45000'/g)).toHaveLength(4);
    expect(migration.match(/BEFORE UPDATE ON/g)).toHaveLength(2);
    expect(migration.match(/BEFORE DELETE ON/g)).toHaveLength(2);
    for (const trigger of [
      "ServiceItem_prevent_update",
      "ServiceItem_prevent_delete",
      "ServiceItemVersion_prevent_update",
      "ServiceItemVersion_prevent_delete",
    ])
      expect(migration).toContain(`CREATE TRIGGER \`${trigger}\``);
  });

  it("contains no business DML or alterations of old business tables", () => {
    expect(migration).not.toMatch(
      /^\s*(?:INSERT\s+INTO|UPDATE\s+`|DELETE\s+FROM)/im,
    );
    expect(migration).not.toMatch(
      /ALTER TABLE `(?:Vehicle|EnergyRecord|ServiceRecord)`/,
    );
    expect(migration).not.toContain("AuditLog_prevent_");
  });

  it("leaves every historical migration present and records their hashes", () => {
    const hashes = oldMigrationPaths.map((directory) =>
      createHash("sha256")
        .update(
          readFileSync(
            path.resolve(
              process.cwd(),
              `prisma/migrations/${directory}/migration.sql`,
            ),
          ),
        )
        .digest("hex"),
    );
    expect(hashes).toEqual(oldMigrationHashes);
  });
});
