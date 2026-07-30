import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const dashboardLayout = readSource("src/app/dashboard/layout.tsx");
const dashboardAuth = readSource("src/app/dashboard/_lib/dashboard-auth.ts");
const dashboardPage = readSource("src/app/dashboard/page.tsx");
const dashboardShell = readSource(
  "src/components/dashboard/dashboard-shell.tsx",
);
const roleLabels = readSource("src/lib/role-labels.ts");
const navigationSource = dashboardShell.slice(
  dashboardShell.indexOf("const NAVIGATION"),
  dashboardShell.indexOf("] as const;") + "] as const;".length,
);
const accountActionsSource = dashboardShell.slice(
  dashboardShell.indexOf("function AccountActions"),
  dashboardShell.indexOf("function DashboardNavigation"),
);

describe("dashboard authentication layout", () => {
  it("uses one cached dashboard authentication helper for layout and page", () => {
    expect(dashboardLayout).toContain("requireDashboardUser()");
    expect(dashboardPage).toContain("requireDashboardUser()");
    expect(dashboardAuth).toContain("cache(async () =>");
    expect(dashboardAuth).toContain("await requireUser()");
    expect(dashboardAuth).not.toContain("getCurrentSession");
  });

  it("preserves the existing authentication redirects and unexpected errors", () => {
    expect(dashboardAuth).toContain(
      "error instanceof PasswordChangeRequiredError",
    );
    expect(dashboardAuth).toContain('redirect("/account/change-password")');
    expect(dashboardAuth).toContain("error instanceof AuthenticationError");
    expect(dashboardAuth).toContain('redirect("/login")');
    expect(dashboardAuth).toContain("throw error");
  });

  it("passes only display name and role into the client shell", () => {
    expect(dashboardLayout).toContain("displayName={user.displayName}");
    expect(dashboardLayout).toContain("role={user.role}");
    expect(dashboardLayout).not.toContain("session=");
    expect(dashboardShell).not.toContain("requireUser");
    expect(dashboardShell).not.toContain("getCurrentSession");
  });
});

describe("dashboard shell", () => {
  it("replaces the old page-local header and logout controls", () => {
    expect(dashboardPage).not.toContain("LogoutButton");
    expect(dashboardPage).not.toContain("CircleGauge");
    expect(dashboardLayout).toContain("<DashboardShell");
    expect(accountActionsSource).toContain("<LogoutButton");
  });

  it("exposes overview to all roles and users only to super admins", () => {
    expect(navigationSource).toContain('label: "概览"');
    expect(navigationSource).toContain('href: "/dashboard"');
    expect(navigationSource).toContain('label: "车辆管理"');
    expect(navigationSource).toContain('href: "/dashboard/vehicles"');
    expect(navigationSource).toContain(
      'roles: ["SUPER_ADMIN", "FAMILY_ADMIN", "MEMBER"]',
    );
    expect(navigationSource).toContain('label: "用户管理"');
    expect(navigationSource).toContain('href: "/dashboard/users"');
    expect(navigationSource).toContain('roles: ["SUPER_ADMIN"]');

    for (const unavailableItem of [
      "保养维修",
      "费用管理",
      "提醒",
      "附件",
      "审计记录",
      "系统设置",
    ]) {
      expect(navigationSource).not.toContain(unavailableItem);
    }
  });

  it("exposes the shared change-password action outside role-filtered navigation", () => {
    expect(accountActionsSource).toContain("<Button");
    expect(accountActionsSource).toContain('type="button"');
    expect(accountActionsSource).toContain("onClick={onChangePassword}");
    expect(accountActionsSource).toContain("修改密码");
    expect(accountActionsSource).toContain("<KeyRound");
    expect(accountActionsSource).toContain('aria-hidden="true"');
    expect(accountActionsSource).toContain('variant="outline"');
    expect(accountActionsSource).not.toContain(
      'href="/account/change-password"',
    );
    expect(accountActionsSource).not.toContain("role");
    expect(navigationSource).not.toContain("/account/change-password");
    expect(dashboardShell).not.toContain("账户设置");
  });

  it("places the shared account actions after both user summaries", () => {
    expect(dashboardShell.match(/<AccountActions/g)).toHaveLength(2);
    expect(dashboardShell.match(/<UserSummary/g)).toHaveLength(2);
    expect(accountActionsSource.indexOf("修改密码")).toBeLessThan(
      accountActionsSource.indexOf("<LogoutButton"),
    );

    const desktopUserArea = dashboardShell.slice(
      dashboardShell.indexOf("<UserSummary"),
      dashboardShell.indexOf("</aside>"),
    );
    expect(desktopUserArea.indexOf("<UserSummary")).toBeLessThan(
      desktopUserArea.indexOf("<AccountActions"),
    );
  });

  it("closes the mobile drawer before opening the shared change-password dialog", () => {
    const mobileUserArea = dashboardShell.slice(
      dashboardShell.lastIndexOf("<UserSummary"),
      dashboardShell.lastIndexOf("</aside>"),
    );

    expect(mobileUserArea).toContain("<AccountActions");
    expect(mobileUserArea).toContain(
      "onChangePassword={openChangePasswordFromDrawer}",
    );
    expect(dashboardShell).toContain(
      "setShouldOpenChangePasswordAfterDrawer(true)",
    );
    expect(dashboardShell).toContain("setIsDrawerOpen(false)");
    expect(dashboardShell).toContain("window.requestAnimationFrame");
    expect(dashboardShell).toContain("window.cancelAnimationFrame");
    expect(dashboardShell).toContain("setIsChangePasswordOpen(true)");
  });

  it("renders one change-password dialog outside the mobile drawer", () => {
    expect(dashboardShell.match(/<ChangePasswordDialog/g)).toHaveLength(1);
    expect(dashboardShell).toContain("onOpenChange={setIsChangePasswordOpen}");
    expect(dashboardShell.indexOf("<ChangePasswordDialog")).toBeGreaterThan(
      dashboardShell.lastIndexOf(") : null}"),
    );
  });

  it("marks the current navigation item accessibly", () => {
    expect(dashboardShell).toContain(
      'aria-current={isCurrent ? "page" : undefined}',
    );
    expect(dashboardShell).toContain("bg-primary-soft text-primary");
    expect(dashboardShell).toContain("pathname.startsWith(`${item.href}/`)");
  });

  it("implements an accessible mobile menu trigger and drawer", () => {
    expect(dashboardShell).toContain('aria-label="打开导航菜单"');
    expect(dashboardShell).toContain("aria-expanded={isDrawerOpen}");
    expect(dashboardShell).toContain('aria-controls="dashboard-mobile-drawer"');
    expect(dashboardShell).toContain('role="dialog"');
    expect(dashboardShell).toContain('aria-modal="true"');
  });

  it("closes the drawer via Escape, backdrop, and navigation", () => {
    expect(dashboardShell).toContain('event.key === "Escape"');
    expect(dashboardShell).toContain('aria-label="关闭导航菜单"');
    expect(dashboardShell).toContain(
      "onNavigate={() => setIsDrawerOpen(false)}",
    );
  });

  it("locks body scrolling and restores focus after closing", () => {
    expect(dashboardShell).toContain('document.body.style.overflow = "hidden"');
    expect(dashboardShell).toContain(
      "document.body.style.overflow = previousOverflow",
    );
    expect(dashboardShell).toContain("closeButtonRef.current?.focus()");
    expect(dashboardShell).toContain("menuButtonRef.current?.focus()");
    expect(dashboardShell).toContain(
      'removeEventListener("keydown", handleKeyDown)',
    );
  });

  it("uses a Unicode-safe avatar fallback", () => {
    expect(dashboardShell).toContain(
      'Array.from(displayName.trim())[0] ?? "家"',
    );
  });

  it("uses shared role labels", () => {
    expect(dashboardShell).toContain("getRoleLabel(role)");
    expect(dashboardPage).toContain("getRoleLabel(user.role)");
    expect(roleLabels).toContain('SUPER_ADMIN: "超级管理员"');
    expect(roleLabels).toContain('FAMILY_ADMIN: "家庭管理员"');
    expect(roleLabels).toContain('MEMBER: "家庭成员"');
    expect(roleLabels).toContain('"未知角色"');
  });
});

describe("dashboard overview", () => {
  it("shows three real account and system status cards", () => {
    expect(dashboardPage).toContain('label: "当前账户"');
    expect(dashboardPage).toContain('label: "当前权限"');
    expect(dashboardPage).toContain('label: "系统状态"');
    expect(dashboardPage).toContain('value: "运行正常"');
  });

  it("links to the enabled vehicle management area", () => {
    expect(dashboardPage).toContain("车辆管理已启用");
    expect(dashboardPage).toContain("进入车辆管理");
    expect(dashboardPage).toContain('href="/dashboard/vehicles"');
  });

  it("does not manufacture business statistics", () => {
    for (const fakeStatistic of [
      "车辆数量",
      "本月费用",
      "保养次数",
      "待办数量",
      "示例车辆",
      "示例家庭成员",
    ]) {
      expect(dashboardPage).not.toContain(fakeStatistic);
    }
  });
});
