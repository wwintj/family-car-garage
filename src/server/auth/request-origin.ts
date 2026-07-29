import "server-only";

import type { NextRequest } from "next/server";

import { getCanonicalAppOrigin } from "@/lib/env";

function parseOrigin(value: string | undefined): string | null {
  if (!value) {
    return null;
  }

  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export function isTrustedRequestOrigin(request: NextRequest): boolean {
  const requestOrigin = parseOrigin(request.headers.get("origin") ?? undefined);

  if (!requestOrigin) {
    return false;
  }

  const canonicalOrigin = getCanonicalAppOrigin();

  if (process.env.NODE_ENV === "production") {
    return requestOrigin === canonicalOrigin;
  }

  return (
    requestOrigin === canonicalOrigin ||
    requestOrigin === request.nextUrl.origin
  );
}
