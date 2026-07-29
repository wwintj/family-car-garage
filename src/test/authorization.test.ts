import { beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@/generated/prisma/client";

const { getCurrentSession } = vi.hoisted(() => ({
  getCurrentSession: vi.fn(),
}));

vi.mock("@/server/auth/session", () => ({
  getCurrentSession,
}));

import { requireRole } from "@/server/auth/authorization";
import {
  PasswordChangeRequiredError,
  requireAuthenticatedUser,
  requireUser,
} from "@/server/auth/current-user";

function sessionWithMustChangePassword(mustChangePassword: boolean) {
  return {
    id: "session_1",
    user: {
      id: "user_1",
      username: "owner",
      displayName: "Owner",
      role: UserRole.SUPER_ADMIN,
      status: "ACTIVE",
      mustChangePassword,
    },
  };
}

describe("authentication and authorization gates", () => {
  beforeEach(() => {
    getCurrentSession.mockReset();
  });

  it("allows a first-login user through the low-level authentication gate", async () => {
    const session = sessionWithMustChangePassword(true);
    getCurrentSession.mockResolvedValue(session);

    await expect(requireAuthenticatedUser()).resolves.toEqual({
      session,
      user: session.user,
    });
  });

  it("blocks a first-login user from the normal user gate", async () => {
    getCurrentSession.mockResolvedValue(sessionWithMustChangePassword(true));

    await expect(requireUser()).rejects.toMatchObject({
      code: "PASSWORD_CHANGE_REQUIRED",
    });
    await expect(requireUser()).rejects.toBeInstanceOf(
      PasswordChangeRequiredError,
    );
  });

  it("allows the user after the password-change requirement is cleared", async () => {
    getCurrentSession.mockResolvedValue(sessionWithMustChangePassword(false));

    await expect(requireUser()).resolves.toMatchObject({
      user: { id: "user_1" },
    });
  });

  it("does not let role authorization bypass the password-change gate", async () => {
    getCurrentSession.mockResolvedValue(sessionWithMustChangePassword(true));

    await expect(requireRole(UserRole.SUPER_ADMIN)).rejects.toMatchObject({
      code: "PASSWORD_CHANGE_REQUIRED",
    });
  });
});
