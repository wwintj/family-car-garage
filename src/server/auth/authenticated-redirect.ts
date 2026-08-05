import "server-only";

import {
  CALLBACK_URL_PARAM,
  DEFAULT_AUTHENTICATED_PATH,
  PASSWORD_CHANGE_PATH,
} from "@/lib/auth-navigation";

const INTERNAL_ORIGIN = "https://internal.invalid";

function isDashboardPath(value: string): boolean {
  if (
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    return false;
  }

  let parsed: URL;

  try {
    parsed = new URL(value, INTERNAL_ORIGIN);
  } catch {
    return false;
  }

  return (
    parsed.origin === INTERNAL_ORIGIN &&
    parsed.hash === "" &&
    (parsed.pathname === "/dashboard" ||
      parsed.pathname.startsWith("/dashboard/"))
  );
}

export function getSafeAuthenticatedCallbackUrl(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const candidate = value.trim();

  if (!candidate || !isDashboardPath(candidate)) {
    return null;
  }

  let decoded: string;

  try {
    decoded = decodeURIComponent(candidate);
  } catch {
    return null;
  }

  return isDashboardPath(decoded) ? candidate : null;
}

export function getAuthenticatedRedirect({
  callbackUrl,
  mustChangePassword,
}: {
  callbackUrl: unknown;
  mustChangePassword: boolean;
}): string {
  if (mustChangePassword) {
    return PASSWORD_CHANGE_PATH;
  }

  return (
    getSafeAuthenticatedCallbackUrl(callbackUrl) ?? DEFAULT_AUTHENTICATED_PATH
  );
}

export function getLoginUrl(callbackUrl: unknown): string {
  const safeCallbackUrl = getSafeAuthenticatedCallbackUrl(callbackUrl);

  return safeCallbackUrl
    ? `/login?${CALLBACK_URL_PARAM}=${encodeURIComponent(safeCallbackUrl)}`
    : "/login";
}
