import { describe, expect, it } from "vitest";

import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from "@/lib/password-policy";
import {
  hashPassword,
  isPasswordReused,
  verifyPassword,
} from "@/server/auth/password";

const VALID_PASSWORD = "correct horse battery staple";

describe("password hashing", () => {
  it("verifies the correct password and rejects the wrong password", async () => {
    const passwordHash = await hashPassword(VALID_PASSWORD);

    await expect(verifyPassword(VALID_PASSWORD, passwordHash)).resolves.toBe(
      true,
    );
    await expect(
      verifyPassword("incorrect horse battery staple", passwordHash),
    ).resolves.toBe(false);
  });

  it("uses an independent random salt for every hash", async () => {
    const firstHash = await hashPassword(VALID_PASSWORD);
    const secondHash = await hashPassword(VALID_PASSWORD);

    expect(firstHash).not.toBe(secondHash);
  });

  it("fails safely for a damaged hash", async () => {
    await expect(
      verifyPassword(VALID_PASSWORD, "scrypt$damaged"),
    ).resolves.toBe(false);
  });

  it.each([
    ["an overlong hash", "x".repeat(513)],
    [
      "tampered cost parameters",
      "scrypt$v=1$N=32768$r=8$p=1$dk=64$salt=AAAAAAAAAAAAAAAAAAAAAA$hash=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA$",
    ],
    [
      "extra segments",
      "scrypt$v=1$N=16384$r=8$p=1$dk=64$salt=AAAAAAAAAAAAAAAAAAAAAA$hash=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA$extra$",
    ],
    [
      "a wrong key length",
      `scrypt$v=1$N=16384$r=8$p=1$dk=64$salt=${Buffer.alloc(16).toString("base64url")}$hash=${Buffer.alloc(63).toString("base64url")}$`,
    ],
    [
      "an overlong salt",
      `scrypt$v=1$N=16384$r=8$p=1$dk=64$salt=${Buffer.alloc(17).toString("base64url")}$hash=${Buffer.alloc(64).toString("base64url")}$`,
    ],
    [
      "non-canonical Base64URL",
      `scrypt$v=1$N=16384$r=8$p=1$dk=64$salt=${Buffer.alloc(16).toString("base64url")}=$hash=${Buffer.alloc(64).toString("base64url")}$`,
    ],
  ])("fails safely for %s", async (_case, passwordHash) => {
    await expect(verifyPassword(VALID_PASSWORD, passwordHash)).resolves.toBe(
      false,
    );
  });

  it.each([
    ["N=16384", "N=16384junk"],
    ["r=8", "r=8foo"],
    ["p=1", "p=1x"],
    ["dk=64", "dk=64extra"],
    ["N=16384", "N=016384"],
  ])(
    "rejects the non-canonical parameter replacement %s -> %s",
    async (canonical, replacement) => {
      const passwordHash = await hashPassword(VALID_PASSWORD);
      const tamperedHash = passwordHash.replace(
        `$${canonical}$`,
        `$${replacement}$`,
      );

      await expect(verifyPassword(VALID_PASSWORD, tamperedHash)).resolves.toBe(
        false,
      );
    },
  );

  it("rejects too-short, too-long, and whitespace-only input", async () => {
    await expect(
      hashPassword("x".repeat(PASSWORD_MIN_LENGTH - 1)),
    ).rejects.toThrow();
    await expect(
      hashPassword("x".repeat(PASSWORD_MAX_LENGTH + 1)),
    ).rejects.toThrow();
    await expect(
      hashPassword(" ".repeat(PASSWORD_MIN_LENGTH)),
    ).rejects.toThrow();
  });

  it("detects reuse of a valid two-character current password", async () => {
    const currentPassword = "ab";
    const currentHash = await hashPassword(currentPassword);

    await expect(isPasswordReused(currentPassword, currentHash)).resolves.toBe(
      true,
    );
  });
});
