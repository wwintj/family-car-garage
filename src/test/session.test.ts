import { describe, expect, it, vi } from "vitest";

import { SESSION_COOKIE_NAME } from "@/server/auth/constants";
import { getSessionCookieOptions } from "@/server/auth/session-cookie";
import {
  createSessionToken,
  hashSessionToken,
  isValidSessionToken,
} from "@/server/auth/session-token";
import { rotateUserSessions } from "@/server/auth/session";

describe("database session primitives", () => {
  it("creates a Base64URL token and a stable SHA-256 hash", () => {
    const token = createSessionToken();
    const firstHash = hashSessionToken(token);
    const secondHash = hashSessionToken(token);

    expect(SESSION_COOKIE_NAME).toBe("fcg_session");
    expect(isValidSessionToken(token)).toBe(true);
    expect(firstHash).toMatch(/^[a-f0-9]{64}$/);
    expect(firstHash).toBe(secondHash);
  });

  it("fails safely for damaged session tokens", () => {
    expect(isValidSessionToken("not-a-valid-token")).toBe(false);
    expect(hashSessionToken("not-a-valid-token")).toBeNull();
    expect(hashSessionToken("")).toBeNull();
  });

  it("builds the required development cookie settings", () => {
    vi.stubEnv("NODE_ENV", "test");
    const expires = new Date("2030-01-01T00:00:00.000Z");

    expect(getSessionCookieOptions(expires)).toEqual({
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      path: "/",
      expires,
    });
    vi.unstubAllEnvs();
  });

  it("enables secure cookies in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(getSessionCookieOptions(new Date()).secure).toBe(true);
    vi.unstubAllEnvs();
  });

  it("revokes every old session and creates a different current token", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("APP_URL", "http://localhost:3000");
    vi.stubEnv(
      "DATABASE_URL",
      "mysql://placeholder:placeholder@127.0.0.1:3306/placeholder",
    );
    vi.stubEnv("UPLOAD_BASE_DIR", "/tmp/family-car-garage-test");
    vi.stubEnv("PRIVATE_UPLOAD_DIR", "/tmp/family-car-garage-test/private");
    vi.stubEnv("TEMP_UPLOAD_DIR", "/tmp/family-car-garage-test/temp");
    vi.stubEnv("LOG_DIR", "/tmp/family-car-garage-test/logs");

    const oldToken = createSessionToken();
    const updateMany = vi.fn().mockResolvedValue({ count: 3 });
    const create = vi.fn(async ({ data }) => ({
      id: "new_session",
      ...data,
      createdAt: new Date(),
      lastSeenAt: new Date(),
      revokedAt: null,
    }));
    const client = {
      session: {
        updateMany,
        create,
      },
    } as unknown as Parameters<typeof rotateUserSessions>[2];

    const rotated = await rotateUserSessions(
      "user_1",
      {
        ipAddress: "192.0.2.10",
        userAgent: "test-agent",
      },
      client,
    );

    expect(rotated.revokedSessionCount).toBe(3);
    expect(rotated.token).not.toBe(oldToken);
    expect(updateMany).toHaveBeenCalledWith({
      where: { userId: "user_1", revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "user_1",
        ipAddress: "192.0.2.10",
        userAgent: "test-agent",
        tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    });
    vi.unstubAllEnvs();
  });
});
