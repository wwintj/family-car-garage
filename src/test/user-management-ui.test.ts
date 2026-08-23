import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const page = readSource("src/app/dashboard/users/page.tsx");
const dashboardPage = readSource("src/app/dashboard/page.tsx");
const vehiclesPage = readSource("src/app/dashboard/vehicles/page.tsx");
const shell = readSource("src/components/dashboard/dashboard-shell.tsx");
const notice = readSource("src/components/dashboard/dashboard-notice.tsx");
const management = readSource("src/components/users/user-management.tsx");
const list = readSource("src/components/users/user-list.tsx");
const createDialog = readSource("src/components/users/create-user-dialog.tsx");
const resetPasswordDialog = readSource(
  "src/components/users/reset-password-dialog.tsx",
);
const dialogs = [
  "src/components/users/create-user-dialog.tsx",
  "src/components/users/edit-user-dialog.tsx",
  "src/components/users/reset-password-dialog.tsx",
]
  .map(readSource)
  .join("\n");
const dialog = readSource("src/components/ui/dialog.tsx");
const confirmDialog = readSource("src/components/ui/confirm-dialog.tsx");

describe("user management page authorization", () => {
  it("requires the shared dashboard user and redirects non-super-admins", () => {
    expect(page).toContain("requireDashboardUser()");
    expect(page).toContain('user.role !== "SUPER_ADMIN"');
    expect(page).toContain('redirect("/dashboard?notice=users-forbidden")');
  });

  it("shows and clears the forbidden notice through a toast", () => {
    expect(dashboardPage).toContain('requestedNotice === "users-forbidden"');
    expect(vehiclesPage).toContain("<DashboardNotice");
    expect(notice).toContain('notice !== "users-forbidden"');
    expect(notice).toContain('toast.error("你没有权限访问用户管理")');
    expect(notice).toContain('router.replace("/dashboard"');
  });

  it("only gives super admins the users navigation item", () => {
    expect(shell).toContain('href: "/dashboard/users"');
    expect(shell).toContain('roles: ["SUPER_ADMIN"]');
    expect(shell).toContain(
      "(item.roles as readonly UserRole[]).includes(role)",
    );
    expect(shell).toContain("pathname.startsWith(`${item.href}/`)");
  });
});

describe("responsive user list", () => {
  it("renders the approved heading and create action", () => {
    expect(management).toContain("用户管理");
    expect(management).toContain("管理家庭成员的账户、角色和登录状态。");
    expect(management).toContain("新增用户");
  });

  it("uses a desktop table and separate mobile cards", () => {
    expect(list).toContain("hidden overflow-x-auto");
    expect(list).toContain("<table");
    expect(list).toContain("md:hidden");
    expect(list).toContain("<article");
    expect(list).toContain("break-all");
  });

  it("uses the role-specific operation rules", () => {
    expect(list).toContain('user.role === "SUPER_ADMIN" && !isCurrentUser');
    expect(list).toContain("编辑资料");
    expect(list).toContain("重置密码");
    expect(list).toContain('"禁用"');
    expect(list).toContain('"启用"');
  });

  it("never renders password hashes or sensitive session fields", () => {
    for (const source of [page, management, list, dialogs]) {
      expect(source).not.toContain("passwordHash");
      expect(source).not.toContain("tokenHash");
      expect(source).not.toContain("sessionToken");
    }
  });
});

describe("user management dialogs", () => {
  it("uses the shared dialog for create, edit, and reset forms", () => {
    expect(dialogs.match(/<Dialog/g)).toHaveLength(3);
    expect(dialogs).toContain('title="新增用户"');
    expect(dialogs).toContain("编辑资料");
    expect(dialogs).toContain("新临时密码");
  });

  it("does not offer super-admin creation or role promotion", () => {
    expect(dialogs).not.toContain('<option value="SUPER_ADMIN">');
    expect(dialogs).toContain('<option value="MEMBER">');
    expect(dialogs).toContain('<option value="FAMILY_ADMIN">');
  });

  it("uses accessible password visibility controls", () => {
    const passwordInput = readSource("src/components/users/password-input.tsx");

    expect(passwordInput).toContain('type="button"');
    expect(passwordInput).toContain("aria-label=");
    expect(passwordInput).toContain("aria-pressed={isVisible}");
    expect(passwordInput).toContain('variant="ghost"');
  });

  it("validates create and reset passwords with the shared client policy", () => {
    expect(createDialog).toContain(
      "getNewPasswordValidationMessage(form.password)",
    );
    expect(createDialog).toContain(
      "getNewPasswordValidationMessage(form.confirmPassword)",
    );
    expect(resetPasswordDialog).toContain(
      "getNewPasswordValidationMessage(password)",
    );
    expect(resetPasswordDialog).toContain(
      "getNewPasswordValidationMessage(confirmPassword)",
    );
  });

  it("prevents repeat submissions and refreshes after success", () => {
    expect(
      dialogs.match(/if \(isPending\)/g)?.length ?? 0,
    ).toBeGreaterThanOrEqual(3);
    expect(
      dialogs.match(/disabled=\{isPending\}/g)?.length ?? 0,
    ).toBeGreaterThan(5);
    expect(
      dialogs.match(/router\.refresh\(\)/g)?.length ?? 0,
    ).toBeGreaterThanOrEqual(3);
    expect(management).toContain("pendingStatusUserId");
    expect(management).not.toContain("optimistic");
  });

  it("uses ConfirmDialog for disable and preserves its public API", () => {
    expect(management).toContain("<ConfirmDialog");
    expect(management).toContain('confirmLabel="确认禁用"');
    expect(management).toContain('variant="danger"');
    expect(confirmDialog).toContain("export type ConfirmDialogProps");
    expect(confirmDialog).toContain("<Dialog");
  });

  it("keeps dialog focus, listener, and nested scroll lock cleanup", () => {
    expect(dialog).toContain("data-dialog-initial-focus");
    expect(dialog).toContain('event.key === "Escape"');
    expect(dialog).toContain('event.key !== "Tab"');
    expect(dialog).toContain('removeEventListener("keydown", handleKeyDown)');
    expect(dialog).toContain("bodyScrollLockCount");
    expect(dialog).toContain("releaseBodyScrollLock()");
    expect(dialog).toContain("previouslyFocusedRef.current?.focus()");
  });

  it("does not persist credentials or use browser alerts", () => {
    expect(dialogs).not.toMatch(/localStorage|sessionStorage|alert\(/);
    expect(management).not.toMatch(/localStorage|sessionStorage|alert\(/);
  });
});
