import { describe, expect, it } from "vitest";

import {
  changePasswordRequestSchema,
  credentialPasswordSchema,
  loginRequestSchema,
  normalizeUsername,
  passwordSchema,
  usernameSchema,
} from "@/server/auth/validation";
import {
  getCredentialPasswordValidationMessage,
  getNewPasswordValidationMessage,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MAX_LENGTH_MESSAGE,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MIN_LENGTH_MESSAGE,
  PASSWORD_WHITESPACE_MESSAGE,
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

  it("enforces the new-password length boundaries by Unicode code point", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(12);
    expect(
      passwordSchema.safeParse("a".repeat(PASSWORD_MIN_LENGTH - 1)).success,
    ).toBe(false);
    expect(
      passwordSchema.safeParse("a".repeat(PASSWORD_MIN_LENGTH)).success,
    ).toBe(true);
    expect(
      passwordSchema.safeParse("a".repeat(PASSWORD_MIN_LENGTH + 1)).success,
    ).toBe(true);
    expect(
      passwordSchema.safeParse("a".repeat(PASSWORD_MAX_LENGTH)).success,
    ).toBe(true);
    expect(
      passwordSchema.safeParse("a".repeat(PASSWORD_MAX_LENGTH + 1)).success,
    ).toBe(false);
  });

  it("uses the same code-point-safe policy helper for client validation", () => {
    expect(
      getNewPasswordValidationMessage("a".repeat(PASSWORD_MIN_LENGTH - 1)),
    ).toBe(PASSWORD_MIN_LENGTH_MESSAGE);
    expect(
      getNewPasswordValidationMessage("a".repeat(PASSWORD_MIN_LENGTH)),
    ).toBeNull();
    expect(
      getNewPasswordValidationMessage("a".repeat(PASSWORD_MIN_LENGTH + 1)),
    ).toBeNull();
    expect(
      getNewPasswordValidationMessage("🔐".repeat(PASSWORD_MIN_LENGTH / 2)),
    ).toBe(PASSWORD_MIN_LENGTH_MESSAGE);
    expect(
      getNewPasswordValidationMessage("🔐".repeat(PASSWORD_MIN_LENGTH)),
    ).toBeNull();
    expect(
      getNewPasswordValidationMessage("🔐".repeat(PASSWORD_MAX_LENGTH)),
    ).toBeNull();
    expect(
      getNewPasswordValidationMessage("🔐".repeat(PASSWORD_MAX_LENGTH + 1)),
    ).toBe(PASSWORD_MAX_LENGTH_MESSAGE);
    expect(
      getNewPasswordValidationMessage(" ".repeat(PASSWORD_MIN_LENGTH)),
    ).toBe(PASSWORD_WHITESPACE_MESSAGE);
    expect(
      getNewPasswordValidationMessage(
        `\n${"a".repeat(PASSWORD_MIN_LENGTH - 1)}\r\n`,
      ),
    ).toBe(PASSWORD_MIN_LENGTH_MESSAGE);
    expect(
      getNewPasswordValidationMessage(
        `\n${"a".repeat(PASSWORD_MAX_LENGTH)}\r\n`,
      ),
    ).toBeNull();
  });

  it("returns the shared minimum-length message", () => {
    for (const password of ["", "a".repeat(PASSWORD_MIN_LENGTH - 1)]) {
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

  it("accepts Unicode and internal-space passphrases without normalization", () => {
    const unicodePassword = "车".repeat(PASSWORD_MIN_LENGTH);
    const emojiPassword = "🔐".repeat(PASSWORD_MIN_LENGTH);
    const passphrase = "family car 2026";

    expect(Array.from(emojiPassword)).toHaveLength(PASSWORD_MIN_LENGTH);
    expect(passwordSchema.parse(unicodePassword)).toBe(unicodePassword);
    expect(passwordSchema.parse(emojiPassword)).toBe(emojiPassword);
    expect(passwordSchema.parse(passphrase)).toBe(passphrase);
  });

  it("rejects whitespace-only passwords and preserves boundary-newline handling", () => {
    expect(
      passwordSchema.safeParse(" ".repeat(PASSWORD_MIN_LENGTH)).success,
    ).toBe(false);

    const password = "family\ncar 2026";

    expect(passwordSchema.parse(`\r\n${password}\n`)).toBe(password);
  });

  it("allows an existing short password through login validation", () => {
    expect(
      loginRequestSchema.safeParse({
        username: "owner",
        password: "OldPwd8",
      }).success,
    ).toBe(true);

    expect(credentialPasswordSchema.safeParse("OldPwd8").success).toBe(true);
    expect(credentialPasswordSchema.safeParse("").success).toBe(false);
    expect(credentialPasswordSchema.safeParse("   ").success).toBe(false);
    expect(
      credentialPasswordSchema.safeParse("🔐".repeat(PASSWORD_MAX_LENGTH))
        .success,
    ).toBe(true);
    expect(
      credentialPasswordSchema.safeParse("🔐".repeat(PASSWORD_MAX_LENGTH + 1))
        .success,
    ).toBe(false);
    expect(getCredentialPasswordValidationMessage("OldPwd8")).toBeNull();
  });

  it("allows a short current password while enforcing the new password policy", () => {
    expect(
      changePasswordRequestSchema.safeParse({
        currentPassword: "OldPwd8",
        newPassword: "New family passphrase 2026",
        confirmPassword: "New family passphrase 2026",
      }).success,
    ).toBe(true);

    expect(
      changePasswordRequestSchema.safeParse({
        currentPassword: "OldPwd8",
        newPassword: "a".repeat(PASSWORD_MIN_LENGTH - 1),
        confirmPassword: "a".repeat(PASSWORD_MIN_LENGTH - 1),
      }).success,
    ).toBe(false);
  });

  it("rejects a mismatched new-password confirmation", () => {
    expect(
      changePasswordRequestSchema.safeParse({
        currentPassword: "OldPwd8",
        newPassword: "New family passphrase 2026",
        confirmPassword: "Different passphrase 2026",
      }).success,
    ).toBe(false);
  });

  it("compares confirmations after the existing boundary-newline removal", () => {
    const password = "New family passphrase 2026";
    const result = changePasswordRequestSchema.parse({
      currentPassword: "OldPwd8",
      newPassword: `\n${password}\n`,
      confirmPassword: password,
    });

    expect(result.newPassword).toBe(password);
    expect(result.confirmPassword).toBe(password);
  });
});
