import { readFileSync } from "node:fs";
import path from "node:path";

import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_AUTHENTICATED_PATH,
  PASSWORD_CHANGE_PATH,
} from "@/lib/auth-navigation";
import {
  getAuthenticatedRedirect,
  getLoginUrl,
  getSafeAuthenticatedCallbackUrl,
} from "@/server/auth/authenticated-redirect";
import { proxy } from "@/proxy";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

describe("authenticated redirect policy", () => {
  it.each(["SUPER_ADMIN", "FAMILY_ADMIN", "MEMBER"])(
    "uses the vehicle list as the default for %s",
    () => {
      expect(
        getAuthenticatedRedirect({
          callbackUrl: undefined,
          mustChangePassword: false,
        }),
      ).toBe(DEFAULT_AUTHENTICATED_PATH);
    },
  );

  it.each([
    "/dashboard",
    "/dashboard/vehicles",
    "/dashboard/vehicles/vehicle-id",
    "/dashboard/vehicles/vehicle-id/service",
    "/dashboard/vehicles?status=active",
  ])("preserves the safe callback %s", (callbackUrl) => {
    expect(getSafeAuthenticatedCallbackUrl(callbackUrl)).toBe(callbackUrl);
    expect(
      getAuthenticatedRedirect({
        callbackUrl,
        mustChangePassword: false,
      }),
    ).toBe(callbackUrl);
  });

  it.each([
    ["HTTPS absolute URL", "https://evil.example"],
    ["HTTP absolute URL", "http://evil.example"],
    ["protocol-relative URL", "//evil.example"],
    ["triple-slash URL", "///evil.example"],
    ["backslash URL", "\\evil.example"],
    ["slash-backslash URL", "/\\evil.example"],
    ["JavaScript URL", "javascript:alert(1)"],
    ["data URL", "data:text/html,test"],
    ["file URL", "file:///tmp/test"],
    ["login path", "/login"],
    ["logout path", "/logout"],
    ["API path", "/api/health"],
    ["change-password path", "/account/change-password"],
    ["site root", "/"],
    ["empty value", ""],
    ["blank value", "   "],
    ["bad percent encoding", "/dashboard/%"],
    ["encoded external slash", "/%2F%2Fevil.example"],
    ["encoded external backslash", "/%5C%5Cevil.example"],
    ["encoded protocol-relative URL", "%2F%2Fevil.example"],
    ["double-encoded protocol-relative URL", "%252F%252Fevil.example"],
    ["fragment", "/dashboard#outside"],
  ])("rejects %s", (_case, callbackUrl) => {
    expect(getSafeAuthenticatedCallbackUrl(callbackUrl)).toBeNull();
    expect(
      getAuthenticatedRedirect({
        callbackUrl,
        mustChangePassword: false,
      }),
    ).toBe(DEFAULT_AUTHENTICATED_PATH);
  });

  it.each([undefined, null, 42, {}, []])(
    "safely rejects the non-string callback %j",
    (callbackUrl) => {
      expect(getSafeAuthenticatedCallbackUrl(callbackUrl)).toBeNull();
      expect(
        getAuthenticatedRedirect({
          callbackUrl,
          mustChangePassword: false,
        }),
      ).toBe(DEFAULT_AUTHENTICATED_PATH);
    },
  );

  it.each([undefined, "/dashboard/vehicles/vehicle-id", "//evil.example"])(
    "prioritizes forced password change over callback %s",
    (callbackUrl) => {
      expect(
        getAuthenticatedRedirect({
          callbackUrl,
          mustChangePassword: true,
        }),
      ).toBe(PASSWORD_CHANGE_PATH);
    },
  );

  it.each([
    ["/dashboard/vehicles", "/login?callbackUrl=%2Fdashboard%2Fvehicles"],
    [
      "/dashboard/vehicles?status=active",
      "/login?callbackUrl=%2Fdashboard%2Fvehicles%3Fstatus%3Dactive",
    ],
    [
      "/dashboard/vehicles/vehicle-id/service/record-id/items/item-id",
      "/login?callbackUrl=%2Fdashboard%2Fvehicles%2Fvehicle-id%2Fservice%2Frecord-id%2Fitems%2Fitem-id",
    ],
  ])(
    "round-trips %s through one login URL encoding",
    (callbackUrl, loginUrl) => {
      const generatedLoginUrl = getLoginUrl(callbackUrl);
      const restoredCallbackUrl = new URL(
        generatedLoginUrl,
        "https://internal.invalid",
      ).searchParams.get("callbackUrl");

      expect(generatedLoginUrl).toBe(loginUrl);
      expect(generatedLoginUrl).not.toContain("%25");
      expect(restoredCallbackUrl).toBe(callbackUrl);
      expect(getSafeAuthenticatedCallbackUrl(restoredCallbackUrl)).toBe(
        callbackUrl,
      );
    },
  );

  it("does not encode an invalid callback into the login URL", () => {
    expect(getLoginUrl("https://evil.example")).toBe("/login");
  });

  it("overwrites a malicious client header with the actual request path", () => {
    const response = proxy(
      new NextRequest("https://car.example/dashboard/vehicles?status=active", {
        headers: {
          "x-fcg-request-path": "//evil.example",
        },
      }),
    );

    expect(response.headers.get("x-middleware-override-headers")).toBe(
      "x-fcg-request-path",
    );
    expect(
      response.headers.get("x-middleware-request-x-fcg-request-path"),
    ).toBe("/dashboard/vehicles?status=active");
  });
});

describe("login and dashboard redirect integration", () => {
  const loginPage = readSource("src/app/login/page.tsx");
  const loginForm = readSource("src/components/login-form.tsx");
  const loginRoute = readSource("src/app/api/auth/login/route.ts");
  const dashboardAuth = readSource("src/app/dashboard/_lib/dashboard-auth.ts");
  const dashboardPage = readSource("src/app/dashboard/page.tsx");
  const vehiclesPage = readSource("src/app/dashboard/vehicles/page.tsx");
  const proxy = readSource("src/proxy.ts");
  const changePasswordRoute = readSource(
    "src/app/api/auth/change-password/route.ts",
  );
  const logoutRoute = readSource("src/app/api/auth/logout/route.ts");

  it("validates callbackUrl on both the login page and login API", () => {
    expect(loginPage).toContain("getSafeAuthenticatedCallbackUrl");
    expect(loginPage).toContain(
      "<LoginForm callbackUrl={callbackUrl ?? undefined}",
    );
    expect(loginForm).toContain("...(callbackUrl ? { callbackUrl } : {})");
    expect(loginRoute).toContain("getAuthenticatedRedirect");
    expect(loginRoute).toContain("callbackUrl: requestedCallbackUrl");
    expect(loginForm.match(/router\.replace/g)).toHaveLength(1);
    expect(loginForm).toContain("router.replace(result.redirectTo)");
  });

  it("generates a relative callback from the current protected request", () => {
    expect(proxy).toContain('matcher: ["/dashboard/:path*"]');
    expect(proxy).toContain("request.nextUrl.pathname");
    expect(proxy).toContain("request.nextUrl.search");
    expect(proxy).toContain("requestHeaders.set(");
    expect(dashboardAuth).toContain("await headers()");
    expect(dashboardAuth).toContain("getLoginUrl(");
    expect(dashboardAuth).not.toContain('redirect("/login")');
  });

  it("authenticates before rendering the server-side dashboard overview", () => {
    expect(
      dashboardPage.indexOf("await requireDashboardUser()"),
    ).toBeGreaterThan(-1);
    expect(
      dashboardPage.indexOf("await getDashboardOverview("),
    ).toBeGreaterThan(dashboardPage.indexOf("await requireDashboardUser()"));
    expect(dashboardPage).not.toContain("DEFAULT_AUTHENTICATED_PATH");
    expect(dashboardPage).not.toContain("redirect(");
    expect(dashboardPage).toContain("<DashboardOverview");
    expect(dashboardPage).not.toContain("useEffect");
    expect(dashboardPage).not.toContain("router.push");
    expect(dashboardPage).not.toContain("router.replace");
    expect(vehiclesPage).not.toContain("DEFAULT_AUTHENTICATED_PATH");
    expect(vehiclesPage).not.toContain("redirect(");
  });

  it("uses the same default after a successful standalone password change", () => {
    expect(changePasswordRoute).toContain("DEFAULT_AUTHENTICATED_PATH");
    expect(changePasswordRoute).toContain(
      "redirectTo: DEFAULT_AUTHENTICATED_PATH",
    );
  });

  it("leaves login failures, disabled users, locking, sessions, and logout intact", () => {
    expect(loginRoute).toContain("loginFailureResponse()");
    expect(loginRoute).toContain('user.status === "DISABLED"');
    expect(loginRoute).toContain("LoginFailureReason.ACCOUNT_DISABLED");
    expect(loginRoute).toContain("transitionLoginFailure(user, now)");
    expect(loginRoute).toContain("createSession(");
    expect(loginRoute).toContain("getSessionCookieOptions(");
    expect(loginRoute).toContain("response.cookies.set(");
    expect(logoutRoute).toContain("revokeSession(");
    expect(logoutRoute).toContain('redirectTo: "/login"');
  });
});
