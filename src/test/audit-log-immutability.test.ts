import { describe, expect, it } from "vitest";

import {
  assertAuditLogOperationAllowed,
  AuditLogImmutableError,
} from "@/server/db/prisma";

describe("AuditLog application immutability guard", () => {
  it.each(["update", "updateMany", "delete", "deleteMany", "upsert"])(
    "blocks %s",
    (operation) => {
      expect(() => assertAuditLogOperationAllowed(operation)).toThrow(
        AuditLogImmutableError,
      );
    },
  );

  it("allows append and read operations", () => {
    expect(() => assertAuditLogOperationAllowed("create")).not.toThrow();
    expect(() => assertAuditLogOperationAllowed("findMany")).not.toThrow();
  });
});
