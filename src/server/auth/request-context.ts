import "server-only";

import { isIP } from "node:net";

import type { NextRequest } from "next/server";

import {
  MAX_IP_ADDRESS_LENGTH,
  MAX_USER_AGENT_LENGTH,
} from "@/server/auth/constants";

export type RequestContext = {
  ipAddress: string | null;
  userAgent: string | null;
};

function normalizeIpAddress(value: string | null): string | null {
  const candidate = value?.trim();

  if (
    !candidate ||
    candidate.length > MAX_IP_ADDRESS_LENGTH ||
    isIP(candidate) === 0
  ) {
    return null;
  }

  return candidate;
}

function normalizeUserAgent(value: string | null): string | null {
  const candidate = value?.replaceAll("\0", "").trim();

  if (!candidate) {
    return null;
  }

  return candidate.slice(0, MAX_USER_AGENT_LENGTH);
}

export function getRequestContext(request: NextRequest): RequestContext {
  const realIp = request.headers.get("x-real-ip");
  const forwardedIp = request.headers.get("x-forwarded-for")?.split(",", 1)[0];

  return {
    ipAddress:
      normalizeIpAddress(realIp) ?? normalizeIpAddress(forwardedIp ?? null),
    userAgent: normalizeUserAgent(request.headers.get("user-agent")),
  };
}
