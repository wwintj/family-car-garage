import { describe, expect, it } from "vitest";

import { isPasswordChangeTransactionAuthenticated } from "@/server/auth/password-change-auth";

const NOW = new Date("2030-01-01T00:00:00.000Z");
const ACTIVE_USER = {
  id: "user_1",
  status: "ACTIVE" as const,
};
const VALID_SESSION = {
  userId: "user_1",
  revokedAt: null,
  expiresAt: new Date("2030-01-01T01:00:00.000Z"),
};

describe("password-change transaction authentication", () => {
  it("accepts only an active user and matching live session", () => {
    expect(
      isPasswordChangeTransactionAuthenticated(
        "user_1",
        ACTIVE_USER,
        VALID_SESSION,
        NOW,
      ),
    ).toBe(true);
  });

  it.each([
    ["missing user", null, VALID_SESSION],
    [
      "disabled user",
      { ...ACTIVE_USER, status: "DISABLED" as const },
      VALID_SESSION,
    ],
    ["missing session", ACTIVE_USER, null],
    [
      "session for another user",
      ACTIVE_USER,
      { ...VALID_SESSION, userId: "user_2" },
    ],
    [
      "revoked session",
      ACTIVE_USER,
      { ...VALID_SESSION, revokedAt: new Date("2029-12-31T23:00:00.000Z") },
    ],
    ["expired session", ACTIVE_USER, { ...VALID_SESSION, expiresAt: NOW }],
  ])("rejects a %s", (_case, user, session) => {
    expect(
      isPasswordChangeTransactionAuthenticated("user_1", user, session, NOW),
    ).toBe(false);
  });
});
