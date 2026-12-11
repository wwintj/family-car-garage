import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const globals = readSource("src/app/globals.css");
const layout = readSource("src/app/layout.tsx");
const loginPage = readSource("src/app/login/page.tsx");
const changePasswordPage = readSource(
  "src/app/account/change-password/page.tsx",
);
const loginForm = readSource("src/components/login-form.tsx");
const changePasswordForm = readSource(
  "src/components/change-password-form.tsx",
);
const button = readSource("src/components/ui/button.tsx");
const themeLib = readSource("src/lib/theme.ts");
const input = readSource("src/components/ui/input.tsx");
const inlineAlert = readSource("src/components/ui/inline-alert.tsx");

describe("authentication UI theme", () => {
  it("maps the light garage palette to Tailwind semantic colors", () => {
    expect(globals).toContain("--background: #f4f7f8");
    expect(globals).toContain("--primary: #1f6f78");
    expect(globals).toContain("--danger-soft: #fff1f2");
    expect(globals).toContain("--color-background: var(--background)");
    expect(globals).toContain("--color-primary: var(--primary)");
    expect(globals).toContain("--color-border: var(--border)");
  });

  it("uses the teal browser theme color in light mode and supports dark mode", () => {
    // M1: light, dark and system themes. Light keeps the approved teal color.
    expect(layout).toContain('colorScheme: "light dark"');
    expect(layout).toContain(
      '{ media: "(prefers-color-scheme: light)", color: THEME_COLORS.light }',
    );
    expect(layout).toContain(
      '{ media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark }',
    );
    expect(themeLib).toContain('light: "#1F6F78"');
    expect(layout).toContain("data-theme={theme}");
  });

  it("uses semantic button variants including ghost", () => {
    expect(button).not.toContain("bg-neutral-900");
    // M1: solid button text uses a theme token (white in the light theme).
    expect(button).toContain("bg-primary text-primary-foreground");
    expect(button).not.toContain("text-white");
    expect(globals).toContain("--primary-foreground: #ffffff");
    expect(button).toContain("hover:bg-primary-hover");
    expect(button).toContain("ghost:");
    expect(button).toContain("bg-transparent text-muted-foreground");
  });

  it("uses semantic input colors and supports invalid state styling", () => {
    expect(input).toContain("border-border bg-surface");
    expect(input).toContain("text-foreground");
    expect(input).toContain("placeholder:text-subtle-foreground");
    expect(input).toContain("focus-visible:border-primary");
    expect(input).toContain("aria-invalid:border-danger");
  });

  it("uses the approved login copy without obsolete navigation or copy", () => {
    expect(loginPage).toContain("家庭专用 · 私密访问");
    expect(loginPage).toContain("一家人的车辆，");
    expect(loginPage).toContain("都在这里安心管理。");
    expect(loginPage).toContain("私密系统 · 不开放注册");
    expect(loginPage).not.toContain("Private access");
    expect(loginPage).not.toContain("系统仍在初始化阶段");
    expect(loginPage).not.toContain("返回首页");
  });

  it("uses the approved change-password explanation", () => {
    expect(changePasswordPage).toContain(
      "请验证当前密码，然后设置新的登录密码。",
    );
    expect(changePasswordPage).not.toContain("长密码");
  });

  it("preserves authentication endpoints and successful redirect behavior", () => {
    expect(loginForm).toContain('fetch("/api/auth/login"');
    expect(changePasswordForm).toContain('fetch("/api/auth/change-password"');

    for (const source of [loginForm, changePasswordForm]) {
      expect(source).toContain('method: "POST"');
      expect(source).toContain("router.refresh()");
    }

    expect(loginForm).toContain("router.replace(result.redirectTo)");
    expect(changePasswordForm).toContain(
      "router.replace(successResult.redirectTo)",
    );
  });

  it("uses ghost password controls that cannot submit forms", () => {
    for (const source of [loginForm, changePasswordForm]) {
      expect(source).toContain('variant="ghost"');
      expect(source).toContain('type="button"');
      expect(source).toContain("aria-pressed=");
    }
  });

  it("announces error and success feedback with appropriate live regions", () => {
    expect(inlineAlert).toContain('variant: "success" | "error"');
    expect(inlineAlert).toContain(
      'aria-live={isError ? "assertive" : "polite"}',
    );
    expect(inlineAlert).toContain('role="status"');
    expect(loginForm).toContain("<InlineAlert");
    expect(changePasswordForm).toContain("<InlineAlert");
  });

  it("keeps the shared password policy constants in the change form", () => {
    expect(changePasswordForm).toContain("getNewPasswordValidationMessage");
    expect(changePasswordForm).toContain("PASSWORD_MIN_LENGTH_MESSAGE");
    expect(changePasswordForm).toContain("PASSWORD_MAX_LENGTH");
    expect(changePasswordForm).not.toContain("最多 128 个字符");
    expect(loginForm).not.toContain("getNewPasswordValidationMessage");
  });
});
