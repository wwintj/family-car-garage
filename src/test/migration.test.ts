import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const migrationPath = path.resolve(
  process.cwd(),
  "prisma/migrations/20260729094500_auth_core/migration.sql",
);
const migration = readFileSync(migrationPath, "utf8");

describe("initial authentication migration safety additions", () => {
  it("creates and initializes the singleton SystemState row", () => {
    expect(migration).toContain("CREATE TABLE `SystemState`");
    expect(migration).toMatch(
      /INSERT INTO `SystemState`[\s\S]*VALUES \('global',/,
    );
  });

  it("uses the schema-aligned password hash capacity", () => {
    expect(migration).toContain("`passwordHash` VARCHAR(512) NOT NULL");
    expect(migration).not.toContain("`passwordHash` VARCHAR(255) NOT NULL");
  });

  it("blocks AuditLog updates and deletes with database triggers", () => {
    expect(migration).toContain("CREATE TRIGGER `AuditLog_prevent_update`");
    expect(migration).toContain("BEFORE UPDATE ON `AuditLog`");
    expect(migration).toContain("CREATE TRIGGER `AuditLog_prevent_delete`");
    expect(migration).toContain("BEFORE DELETE ON `AuditLog`");
    expect(migration.match(/SIGNAL SQLSTATE '45000'/g)).toHaveLength(2);
  });

  it("does not contain destructive database or credential statements", () => {
    expect(migration).not.toMatch(/DROP\s+DATABASE/i);
    expect(migration).not.toMatch(/mysql:\/\/[^:\s]+:[^@\s]+@/i);
  });
});
