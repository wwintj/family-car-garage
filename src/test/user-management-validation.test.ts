import { describe, expect, it } from "vitest";

import {
  createUserSchema,
  patchUserSchema,
  resetUserPasswordSchema,
} from "@/server/admin/user-management-validation";
import { PASSWORD_MIN_LENGTH } from "@/lib/password-policy";

const VALID_NEW_PASSWORD = "临时密码 family 2026";

const validCreateInput = {
  username: "family-member",
  displayName: "家庭成员",
  password: VALID_NEW_PASSWORD,
  confirmPassword: VALID_NEW_PASSWORD,
  role: "MEMBER",
  status: "ACTIVE",
};

describe("user management validation", () => {
  it("normalizes usernames through the shared schema", () => {
    const result = createUserSchema.parse({
      ...validCreateInput,
      username: "  Family.Admin  ",
    });

    expect(result.username).toBe("family.admin");
  });

  it("rejects super-admin creation and invalid usernames", () => {
    expect(
      createUserSchema.safeParse({
        ...validCreateInput,
        role: "SUPER_ADMIN",
      }).success,
    ).toBe(false);

    for (const username of ["ab", "a".repeat(33), "family user", "家庭成员"]) {
      expect(
        createUserSchema.safeParse({
          ...validCreateInput,
          username,
        }).success,
      ).toBe(false);
    }
  });

  it("reuses display-name and new-password rules", () => {
    expect(
      createUserSchema.safeParse({
        ...validCreateInput,
        displayName: " ",
      }).success,
    ).toBe(false);
    expect(
      createUserSchema.safeParse({
        ...validCreateInput,
        password: "a".repeat(PASSWORD_MIN_LENGTH - 1),
        confirmPassword: "a".repeat(PASSWORD_MIN_LENGTH - 1),
      }).success,
    ).toBe(false);
    expect(
      createUserSchema.safeParse({
        ...validCreateInput,
        password: "中文".repeat(PASSWORD_MIN_LENGTH / 2),
        confirmPassword: "中文".repeat(PASSWORD_MIN_LENGTH / 2),
      }).success,
    ).toBe(true);
  });

  it("enforces the 11/12 boundary for create and reset password inputs", () => {
    const tooShort = "a".repeat(PASSWORD_MIN_LENGTH - 1);
    const minimum = "a".repeat(PASSWORD_MIN_LENGTH);

    expect(
      createUserSchema.safeParse({
        ...validCreateInput,
        password: tooShort,
        confirmPassword: tooShort,
      }).success,
    ).toBe(false);
    expect(
      createUserSchema.safeParse({
        ...validCreateInput,
        password: minimum,
        confirmPassword: minimum,
      }).success,
    ).toBe(true);
    expect(
      resetUserPasswordSchema.safeParse({
        password: tooShort,
        confirmPassword: tooShort,
      }).success,
    ).toBe(false);
    expect(
      resetUserPasswordSchema.safeParse({
        password: minimum,
        confirmPassword: minimum,
      }).success,
    ).toBe(true);
  });

  it("rejects mismatched password confirmation", () => {
    expect(
      createUserSchema.safeParse({
        ...validCreateInput,
        confirmPassword: "另一个临时密码 2026",
      }).success,
    ).toBe(false);
    expect(
      resetUserPasswordSchema.safeParse({
        password: VALID_NEW_PASSWORD,
        confirmPassword: "不同的临时密码 2026",
      }).success,
    ).toBe(false);
  });

  it("uses a strict discriminated union for patch operations", () => {
    expect(
      patchUserSchema.safeParse({
        action: "update-profile",
        displayName: "新名称",
        role: "MEMBER",
      }).success,
    ).toBe(true);
    expect(
      patchUserSchema.safeParse({
        action: "set-status",
        status: "DISABLED",
      }).success,
    ).toBe(true);
    expect(
      patchUserSchema.safeParse({
        action: "delete",
      }).success,
    ).toBe(false);
    expect(
      patchUserSchema.safeParse({
        action: "set-status",
        status: "ACTIVE",
        role: "MEMBER",
      }).success,
    ).toBe(false);
  });
});
