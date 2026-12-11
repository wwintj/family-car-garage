import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const rootLayout = readSource("src/app/layout.tsx");
const toastProvider = readSource("src/components/ui/toast-provider.tsx");
const logoutButton = readSource("src/components/logout-button.tsx");
const button = readSource("src/components/ui/button.tsx");
const globals = readSource("src/app/globals.css");
const confirmDialog = readSource("src/components/ui/confirm-dialog.tsx");
const dialog = readSource("src/components/ui/dialog.tsx");
const loginForm = readSource("src/components/login-form.tsx");
const changePasswordForm = readSource(
  "src/components/change-password-form.tsx",
);

describe("global toast feedback", () => {
  it("mounts the provider without converting the root layout to a client component", () => {
    expect(rootLayout).toContain("import { ToastProvider }");
    expect(rootLayout).toContain("<ToastProvider>{children}</ToastProvider>");
    expect(rootLayout).not.toContain('"use client"');
  });

  it("provides success, error, and info helpers", () => {
    expect(toastProvider).toContain(
      'type ToastVariant = "success" | "error" | "info"',
    );
    expect(toastProvider).toContain('showToast("success"');
    expect(toastProvider).toContain('showToast("error"');
    expect(toastProvider).toContain('showToast("info"');
  });

  it("uses a four-second default and keeps at most three notifications", () => {
    expect(toastProvider).toContain("const DEFAULT_TOAST_DURATION = 4_000");
    expect(toastProvider).toContain("const MAX_VISIBLE_TOASTS = 3");
    expect(toastProvider).toContain("nextIds.slice(-MAX_VISIBLE_TOASTS)");
  });

  it("supports manual dismissal and cleans all timers", () => {
    expect(toastProvider).toContain('aria-label="关闭通知"');
    expect(toastProvider).toContain("onClick={() => dismiss(toast.id)}");
    expect(toastProvider).toContain("window.clearTimeout(timer)");
    expect(toastProvider).toContain("timersRef.current.clear()");
    expect(toastProvider).not.toContain("key={index}");
  });

  it("uses assertive errors and polite non-error announcements", () => {
    expect(toastProvider).toContain(
      'aria-live={isError ? "assertive" : "polite"}',
    );
    expect(toastProvider).toContain('role={isError ? "alert" : "status"}');
    expect(toastProvider).toContain('aria-hidden="true"');
  });
});

describe("logout feedback", () => {
  it("preserves the logout request and successful navigation", () => {
    expect(logoutButton).toContain('fetch("/api/auth/logout"');
    expect(logoutButton).toContain('method: "POST"');
    expect(logoutButton).toContain('router.replace("/login")');
    expect(logoutButton).toContain("router.refresh()");
    expect(logoutButton).toContain("if (isSubmitting)");
  });

  it("uses toast errors and restores the button state", () => {
    expect(logoutButton).toContain("useToast()");
    expect(logoutButton).toContain('toast.error("退出失败，请稍后重试")');
    expect(logoutButton).toContain('toast.error("退出失败，请检查网络后重试")');
    expect(logoutButton).toContain("setIsSubmitting(false)");
    expect(logoutButton).not.toContain(
      'className="rounded-md border border-red',
    );
  });
});

describe("shared confirmation dialog", () => {
  it("provides a semantic and labelled modal dialog", () => {
    expect(confirmDialog).toContain("<Dialog");
    expect(dialog).toContain('role="dialog"');
    expect(dialog).toContain('aria-modal="true"');
    expect(dialog).toContain("aria-labelledby={titleId}");
    expect(dialog).toContain(
      "aria-describedby={description ? descriptionId : undefined}",
    );
  });

  it("supports Escape, backdrop dismissal, and focus restoration", () => {
    expect(dialog).toContain('event.key === "Escape"');
    expect(dialog).toContain("event.target === event.currentTarget");
    expect(dialog).toContain("previouslyFocusedRef.current?.focus()");
  });

  it("traps forward and reverse tab navigation", () => {
    expect(dialog).toContain('event.key !== "Tab"');
    expect(dialog).toContain("event.shiftKey");
    expect(dialog).toContain("lastElement.focus()");
    expect(dialog).toContain("firstElement.focus()");
  });

  it("prevents pending interactions and uses the danger button variant", () => {
    expect(confirmDialog).toContain("disabled={isPending}");
    expect(confirmDialog).toContain("if (!isPending)");
    expect(confirmDialog).toContain("data-dialog-initial-focus");
    expect(confirmDialog).toContain(
      'variant={variant === "danger" ? "danger" : "default"}',
    );
    expect(button).toContain("danger:");
    // M1: solid button text uses a theme token (white in the light theme).
    expect(button).toContain("bg-danger text-danger-foreground");
    expect(button).not.toContain("text-white");
    expect(globals).toContain("--danger-foreground: #ffffff");
    expect(button).toContain("focus-visible:ring-danger");
  });

  it("keeps authentication forms on inline feedback", () => {
    expect(loginForm).toContain("<InlineAlert");
    expect(changePasswordForm).toContain("<InlineAlert");
    expect(loginForm).not.toContain("useToast");
    expect(changePasswordForm).not.toContain("useToast");
  });
});
