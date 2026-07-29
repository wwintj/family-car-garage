import { describe, expect, it } from "vitest";

import {
  canChangeUserStatus,
  canCreateManagedRole,
  canPerformUserManagement,
  canResetUserPassword,
  canUpdateUserProfile,
  type ManagementActor,
} from "@/server/admin/user-management-policy";

const superAdmin: ManagementActor = {
  id: "admin",
  role: "SUPER_ADMIN",
  status: "ACTIVE",
  mustChangePassword: false,
};

describe("user management policy", () => {
  it("only allows an active, fully initialized super admin", () => {
    expect(canPerformUserManagement(superAdmin)).toBe(true);
    expect(
      canPerformUserManagement({ ...superAdmin, role: "FAMILY_ADMIN" }),
    ).toBe(false);
    expect(canPerformUserManagement({ ...superAdmin, role: "MEMBER" })).toBe(
      false,
    );
    expect(
      canPerformUserManagement({ ...superAdmin, status: "DISABLED" }),
    ).toBe(false);
    expect(
      canPerformUserManagement({
        ...superAdmin,
        mustChangePassword: true,
      }),
    ).toBe(false);
  });

  it("only creates family admins or members", () => {
    expect(canCreateManagedRole("FAMILY_ADMIN")).toBe(true);
    expect(canCreateManagedRole("MEMBER")).toBe(true);
    expect(canCreateManagedRole("SUPER_ADMIN")).toBe(false);
  });

  it("protects the current super admin", () => {
    const self = { id: "admin", role: "SUPER_ADMIN" as const };

    expect(canUpdateUserProfile(superAdmin, self, false)).toBe(true);
    expect(canUpdateUserProfile(superAdmin, self, true)).toBe(false);
    expect(canChangeUserStatus(superAdmin, self)).toBe(false);
    expect(canResetUserPassword(superAdmin, self)).toBe(false);
  });

  it("protects every other super admin", () => {
    const otherSuperAdmin = {
      id: "other-admin",
      role: "SUPER_ADMIN" as const,
    };

    expect(canUpdateUserProfile(superAdmin, otherSuperAdmin, false)).toBe(
      false,
    );
    expect(canChangeUserStatus(superAdmin, otherSuperAdmin)).toBe(false);
    expect(canResetUserPassword(superAdmin, otherSuperAdmin)).toBe(false);
  });

  it("allows supported operations for ordinary users", () => {
    const member = { id: "member", role: "MEMBER" as const };

    expect(canUpdateUserProfile(superAdmin, member, true)).toBe(true);
    expect(canChangeUserStatus(superAdmin, member)).toBe(true);
    expect(canResetUserPassword(superAdmin, member)).toBe(true);
  });
});
