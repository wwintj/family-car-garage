import { describe, expect, it } from "vitest";

import {
  changePasswordRequestSchema,
  loginRequestSchema,
  normalizeUsername,
  passwordSchema,
  usernameSchema,
} from "@/server/auth/validation";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MIN_LENGTH_MESSAGE,
} from "@/lib/password-policy";

describe("authentication input validation", () => {
  it("normalizes usernames before validation", () => {
    expect(normalizeUsername("  Family.Admin  ")).toBe("family.admin");
    expect(usernameSchema.parse("  Family_Admin-1  ")).toBe("family_admin-1");
  });

  it("rejects invalid usernames", () => {
    expect(usernameSchema.safeParse("ab").success).toBe(false);
    expect(usernameSchema.safeParse("family admin").success).toBe(false);
    expect(usernameSchema.safeParse("管理员").success).toBe(false);
  });

  it("validates login requests without changing password characters", () => {
    const result = loginRequestSchema.parse({
      username: "  OWNER  ",
      password: "\ncorrect horse battery staple\n",
    });

    expect(result).toEqual({
      username: "owner",
      password: "correct horse battery staple",
    });
  });

  it("rejects extra login request fields", () => {
    expect(
      loginRequestSchema.safeParse({
        username: "owner",
        password: "correct horse battery staple",
        email: "not-used@example.test",
      }).success,
    ).toBe(false);
  });

  it.each([
    ["two English characters", "ab"],
    ["two digits", "12"],
    ["two Chinese characters", "中文"],
    ["two symbols", "!@"],
    ["the maximum Unicode length", "文".repeat(PASSWORD_MAX_LENGTH)],
  ])("accepts %s", (_case, password) => {
    expect(passwordSchema.safeParse(password).success).toBe(true);
  });

  it("rejects empty and one-character passwords with the shared message", () => {
    for (const password of ["", "a"]) {
      const result = passwordSchema.safeParse(password);

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              message: PASSWORD_MIN_LENGTH_MESSAGE,
            }),
          ]),
        );
      }
    }
  });

  it("rejects whitespace-only and overlong passwords", () => {
    expect(passwordSchema.safeParse("  ").success).toBe(false);
    expect(
      passwordSchema.safeParse("文".repeat(PASSWORD_MAX_LENGTH + 1)).success,
    ).toBe(false);
  });

  it("allows two-character passwords through login and password-change API schemas", () => {
    expect(
      loginRequestSchema.safeParse({
        username: "owner",
        password: "ab",
      }).success,
    ).toBe(true);
    expect(
      changePasswordRequestSchema.safeParse({
        currentPassword: "cd",
        newPassword: "ab",
        confirmPassword: "ab",
      }).success,
    ).toBe(true);
    expect(PASSWORD_MIN_LENGTH).toBe(2);
  });
});
