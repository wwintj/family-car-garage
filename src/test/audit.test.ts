import { describe, expect, it, vi } from "vitest";

import { AuditAction } from "@/generated/prisma/client";
import { sanitizeAuditMetadata } from "@/server/auth/audit-metadata";
import { appendAuditLog, AuditLogValidationError } from "@/server/auth/audit";

describe("audit metadata safety", () => {
  it("keeps ordinary structured metadata", () => {
    expect(
      sanitizeAuditMetadata({
        reason: "INVALID_CREDENTIALS",
        locked: true,
        count: 5,
      }),
    ).toEqual({
      reason: "INVALID_CREDENTIALS",
      locked: true,
      count: 5,
    });
  });

  it.each([
    "apiKey",
    "API_KEY",
    "connectionString",
    "private-key",
    "password",
    "passwordHash",
    "sessionToken",
    "cookie",
    "databaseUrl",
    "authorization",
  ])("rejects the normalized sensitive key %s", (key) => {
    expect(() => sanitizeAuditMetadata({ [key]: "sensitive" })).toThrow();
  });

  it("rejects sensitive fields nested inside arrays", () => {
    expect(() =>
      sanitizeAuditMetadata([{ safe: { credential: "sensitive" } }]),
    ).toThrow();
  });

  it("rejects circular metadata", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    expect(() => sanitizeAuditMetadata(circular)).toThrow("circular reference");
  });

  it("rejects structures beyond the depth limit", () => {
    const root: Record<string, unknown> = {};
    let current = root;

    for (let depth = 0; depth < 7; depth += 1) {
      const child: Record<string, unknown> = {};
      current.child = child;
      current = child;
    }

    expect(() => sanitizeAuditMetadata(root)).toThrow("maximum nesting depth");
  });

  it("rejects metadata above the serialized size limit", () => {
    expect(() =>
      sanitizeAuditMetadata(
        Array.from({ length: 20 }, (_, index) => ({
          [`safeField${index}`]: "x".repeat(1_000),
        })),
      ),
    ).toThrow("maximum serialized size");
  });

  it("rejects a metadata string above 1,000 characters", () => {
    expect(() => sanitizeAuditMetadata({ detail: "x".repeat(1_001) })).toThrow(
      "string above the maximum length",
    );
  });

  it.each([
    ["targetType", "x".repeat(65), undefined],
    ["targetType", "", undefined],
    ["targetId", "User", "x".repeat(65)],
    ["targetId", "User", ""],
  ])(
    "rejects an invalid %s without truncation",
    async (_field, targetType, targetId) => {
      const create = vi.fn();
      const client = {
        auditLog: { create },
      } as unknown as Parameters<typeof appendAuditLog>[1];

      await expect(
        appendAuditLog(
          {
            action: AuditAction.LOGIN_SUCCESS,
            targetType,
            targetId,
          },
          client,
        ),
      ).rejects.toBeInstanceOf(AuditLogValidationError);
      expect(create).not.toHaveBeenCalled();
    },
  );

  it("writes valid targets without changing their values", async () => {
    const create = vi.fn(async (input) => input);
    const client = {
      auditLog: { create },
    } as unknown as Parameters<typeof appendAuditLog>[1];

    await appendAuditLog(
      {
        action: AuditAction.LOGIN_SUCCESS,
        targetType: "User",
        targetId: "user_1",
      },
      client,
    );

    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        targetType: "User",
        targetId: "user_1",
      }),
    });
  });
});
