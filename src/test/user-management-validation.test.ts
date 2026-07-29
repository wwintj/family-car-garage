import { describe, expect, it } from "vitest";

import {
  createUserSchema,
  patchUserSchema,
  resetUserPasswordSchema,
} from "@/server/admin/user-management-validation";

const validCreateInput = {
  username: "family-member",
  displayName: "家庭成员",
  password: "临时密码",
  confirmPassword: "临时密码",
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

  it("reuses display-name and password rules", () => {
    expect(
      createUserSchema.safeParse({
        ...validCreateInput,
        displayName: " ",
      }).success,
    ).toBe(false);
    expect(
      createUserSchema.safeParse({
        ...validCreateInput,
        password: "a",
        confirmPassword: "a",
      }).success,
    ).toBe(false);
    expect(
      createUserSchema.safeParse({
        ...validCreateInput,
        password: "中文",
        confirmPassword: "中文",
      }).success,
    ).toBe(true);
  });

  it("rejects mismatched password confirmation", () => {
    expect(
      createUserSchema.safeParse({
        ...validCreateInput,
        confirmPassword: "不同密码",
      }).success,
    ).toBe(false);
    expect(
      resetUserPasswordSchema.safeParse({
        password: "临时密码",
        confirmPassword: "不同密码",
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
