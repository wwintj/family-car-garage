import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const form = readSource("src/components/change-password-form.tsx");
const passwordDialog = readSource("src/components/change-password-dialog.tsx");
const sharedDialog = readSource("src/components/ui/dialog.tsx");
const page = readSource("src/app/account/change-password/page.tsx");
const api = readSource("src/app/api/auth/change-password/route.ts");

describe("shared change-password form modes", () => {
  it("keeps one request implementation and the approved request fields", () => {
    expect(form.match(/fetch\("\/api\/auth\/change-password"/g)).toHaveLength(
      1,
    );
    expect(form).toContain(
      'const currentPassword = formData.get("currentPassword")',
    );
    expect(form).toContain('const newPassword = formData.get("newPassword")');
    expect(form).toContain(
      'const confirmPassword = formData.get("confirmPassword")',
    );
    expect(form).toContain("body: JSON.stringify({");
    expect(form).toContain('method: "POST"');
  });

  it("splits dialog success from standalone navigation", () => {
    expect(form).toContain("if (onSuccess)");
    expect(form).toContain("onSuccess(successResult)");
    expect(form).toContain("router.replace(successResult.redirectTo)");
    expect(form).toContain("router.refresh()");

    const callbackBranch = form.slice(
      form.indexOf("if (onSuccess)"),
      form.indexOf("setFeedback({", form.indexOf("if (onSuccess)")),
    );
    expect(callbackBranch).not.toContain("router.replace");
  });

  it("always reports pending completion and keeps inline failures", () => {
    expect(form).toContain("onPendingChange?.(true)");
    expect(form).toContain("finally");
    expect(form).toContain("onPendingChange?.(false)");
    expect(form).toContain("<InlineAlert");
    expect(form).toContain("密码修改暂时不可用，请稍后重试");
  });

  it("validates only new password fields with the shared client policy", () => {
    expect(form).toContain("getNewPasswordValidationMessage(newPassword)");
    expect(form).toContain("getNewPasswordValidationMessage(confirmPassword)");
    expect(form).not.toContain(
      "getNewPasswordValidationMessage(currentPassword)",
    );
  });

  it("renders cancel and pending copy in dialog mode", () => {
    const dialogActions = form.slice(
      form.indexOf('{mode === "dialog"'),
      form.indexOf(") : mustChangePassword ?"),
    );

    expect(dialogActions).toContain("onClick={onCancel}");
    expect(dialogActions).toContain('type="button"');
    expect(dialogActions).toContain('variant="outline"');
    expect(dialogActions).toContain("正在修改…");
    expect(dialogActions).toContain("disabled={isSubmitting}");
    expect(dialogActions).not.toContain("返回后台");
  });

  it("uses a safe dashboard link only for optional standalone changes", () => {
    const forcedActions = form.slice(
      form.indexOf(") : mustChangePassword ?"),
      form.indexOf(") : (", form.indexOf(") : mustChangePassword ?")),
    );
    const optionalActions = form.slice(
      form.indexOf(") : (", form.indexOf(") : mustChangePassword ?")),
      form.indexOf("</form>"),
    );

    expect(forcedActions).not.toContain("返回后台");
    expect(forcedActions).not.toContain("取消");
    expect(forcedActions).toContain('className="w-full"');
    expect(optionalActions).toContain('href="/dashboard"');
    expect(optionalActions).toContain("返回后台");
    expect(form).not.toContain("router.back");
  });
});

describe("change-password dialog", () => {
  it("reuses the shared dialog and form with pending protection", () => {
    expect(passwordDialog).toContain("<Dialog");
    expect(passwordDialog).toContain('title="修改密码"');
    expect(passwordDialog).toContain(
      'description="请验证当前密码，然后设置新的登录密码。"',
    );
    expect(passwordDialog).toContain("isPending={isPending}");
    expect(passwordDialog).toContain('mode="dialog"');
    expect(sharedDialog).toContain('event.key === "Escape"');
    expect(sharedDialog).toContain("bodyScrollLockCount");
  });

  it("closes, toasts, and refreshes without path navigation on success", () => {
    expect(passwordDialog).toContain("onOpenChange(false)");
    expect(passwordDialog).toContain(
      'toast.success(result.message || "密码修改成功")',
    );
    expect(passwordDialog).toContain("router.refresh()");
    expect(passwordDialog).not.toContain("router.push");
    expect(passwordDialog).not.toContain("router.replace");
  });

  it("unmounts the form while closed so credentials and errors reset", () => {
    expect(passwordDialog).toContain("if (!open)");
    expect(passwordDialog).toContain("return null");
    expect(passwordDialog).toContain("if (!isPending)");
  });
});

describe("standalone change-password page", () => {
  it("preserves authentication and passes the forced-change state", () => {
    expect(page).toContain("requireAuthenticatedUser()");
    expect(page).toContain('redirect("/login")');
    expect(page).toContain(
      "mustChangePassword={session.user.mustChangePassword}",
    );
    expect(page).toContain('mode="standalone"');
    expect(page).toContain("首次登录，请修改密码");
  });

  it("leaves the secure API contract unchanged", () => {
    for (const contract of [
      "isTrustedRequestOrigin",
      "lockUserRow",
      "lockSessionRow",
      "verifyPassword",
      "isPasswordReused",
      "rotateUserSessions",
      "AuditAction.PASSWORD_CHANGED",
      "AuditAction.SESSION_REVOKED",
      "response.cookies.set",
      '"Cache-Control": "no-store"',
      "redirectTo: DEFAULT_AUTHENTICATED_PATH",
    ]) {
      expect(api).toContain(contract);
    }
  });
});
