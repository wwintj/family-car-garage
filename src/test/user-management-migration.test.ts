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
    "prisma/migrations/20260729230000_add_user_management_audit_actions/migration.sql",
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
];

describe("user management audit migration", () => {
  it("adds all four actions to the Prisma enum", () => {
    for (const action of allAuditActions.slice(-4)) {
      expect(schema).toContain(action);
    }
  });

  it("preserves every old and new AuditAction value", () => {
    for (const action of allAuditActions) {
      expect(migration).toContain(`'${action}'`);
    }
  });

  it("only alters the AuditLog action enum", () => {
    expect(migration).toMatch(
      /^ALTER TABLE `AuditLog`\s+MODIFY `action` ENUM\(/,
    );
    expect(migration).not.toMatch(
      /DROP TABLE|DROP COLUMN|TRUNCATE|DELETE FROM|RENAME TABLE/i,
    );
    expect(migration).not.toMatch(/ALTER TABLE `User`/i);
    expect(migration).not.toMatch(/ALTER TABLE `Session`/i);
  });
});
