import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { formatShanghaiDateTime } from "@/server/admin/user-queries";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const createRoute = readSource("src/app/api/admin/users/route.ts");
const updateRoute = readSource("src/app/api/admin/users/[userId]/route.ts");
const resetRoute = readSource(
  "src/app/api/admin/users/[userId]/reset-password/route.ts",
);
const http = readSource("src/server/admin/user-management-http.ts");
const service = readSource("src/server/admin/user-management.ts");
const rowLocks = readSource("src/server/db/row-locks.ts");
const mutationRoutes = [createRoute, updateRoute, resetRoute];

describe("user management API contract", () => {
  it("uses NextRequest, origin checks, and no-store responses everywhere", () => {
    for (const route of mutationRoutes) {
      expect(route).toContain("NextRequest");
      expect(route).toContain("isTrustedRequestOrigin(request)");
      expect(route).toContain("requireAdminActorSnapshot()");
      expect(route).toContain("adminJson(");
    }

    expect(http).toContain('"Cache-Control": "no-store"');
  });

  it("exposes the three explicit mutation methods and actions", () => {
    expect(createRoute).toContain("export async function POST");
    expect(updateRoute).toContain("export async function PATCH");
    expect(updateRoute).toContain('"update-profile"');
    expect(updateRoute).toContain("setManagedUserStatus");
    expect(resetRoute).toContain("export async function POST");
    expect(resetRoute).toContain("resetManagedUserPassword");
  });

  it("maps stable status codes without exposing password material", () => {
    const completeHttpLayer = [http, createRoute, updateRoute, resetRoute].join(
      "\n",
    );

    for (const status of [401, 403, 404, 409, 503]) {
      expect(completeHttpLayer).toContain(`, ${status})`);
    }

    for (const route of mutationRoutes) {
      expect(route).not.toContain("passwordHash");
      expect(route).not.toContain("console.log");
      expect(route).not.toContain("request body");
    }
  });

  it("handles unique username races through Prisma P2002", () => {
    expect(service).toContain("Prisma.PrismaClientKnownRequestError");
    expect(service).toContain('error.code === "P2002"');
    expect(service).toContain('"USERNAME_EXISTS"');
  });
});

describe("user management transaction contract", () => {
  it("locks the session and ordered unique user rows", () => {
    expect(service).toContain(
      "await lockSessionRow(transaction, actor.sessionId)",
    );
    expect(service).toContain("await lockUserRows(");
    expect(rowLocks).toContain("[...new Set(userIds)].sort");
    expect(rowLocks).toContain("await lockUserRow(client, userId)");
  });

  it("rechecks session and actor authorization inside transactions", () => {
    expect(service).toContain("currentSession.userId !== actor.userId");
    expect(service).toContain("currentSession.revokedAt !== null");
    expect(service).toContain("currentSession.expiresAt <= now");
    expect(service).toContain("!canPerformUserManagement(currentActor)");
  });

  it("revokes all sessions for disable and password reset", () => {
    expect(
      service.match(/revokeAllSessions\(target\.id, transaction\)/g),
    ).toHaveLength(2);
    expect(service).toContain("AuditAction.SESSION_REVOKED");
    expect(service).toContain("revokedCount");
  });

  it("writes each required audit action safely", () => {
    for (const action of [
      "USER_CREATED",
      "USER_UPDATED",
      "USER_STATUS_CHANGED",
      "USER_PASSWORD_RESET",
    ]) {
      expect(service).toContain(`AuditAction.${action}`);
    }

    const resetAudit = service.slice(
      service.indexOf("action: AuditAction.USER_PASSWORD_RESET"),
      service.indexOf(
        "await appendSessionRevocationAudit",
        service.indexOf("action: AuditAction.USER_PASSWORD_RESET"),
      ),
    );
    expect(resetAudit).not.toContain("metadata:");
  });

  it("rejects no-op changes before mutations and audits", () => {
    expect(service).toContain('throwNoChanges("profile")');
    expect(service).toContain('throwNoChanges("status")');
    expect(http).toContain("用户信息未发生变化");
    expect(http).toContain("用户状态未发生变化");
  });
});

describe("user list query contract", () => {
  const queries = readSource("src/server/admin/user-queries.ts");

  it("selects only the approved fields and orders by creation time", () => {
    for (const field of [
      "id",
      "username",
      "displayName",
      "role",
      "status",
      "mustChangePassword",
      "failedLoginCount",
      "lockedUntil",
      "lastLoginAt",
      "createdAt",
    ]) {
      expect(queries).toContain(`${field}: true`);
    }

    expect(queries).not.toContain("passwordHash");
    expect(queries).not.toContain("tokenHash");
    expect(queries).toContain('createdAt: "asc"');
  });

  it("formats dates in Asia/Shanghai predictably", () => {
    expect(formatShanghaiDateTime(new Date("2026-07-29T14:35:00.000Z"))).toBe(
      "2026-07-29 22:35",
    );
    expect(queries).toContain("timeZone: BUSINESS_TIME_ZONE");
    expect(queries).toContain('"尚未登录"');
  });
});
