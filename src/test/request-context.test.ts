import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";

import { getRequestContext } from "@/server/auth/request-context";

describe("request context", () => {
  it("prefers a valid real IP and bounds the user agent", () => {
    const request = new NextRequest("http://localhost/api/test", {
      headers: {
        "x-real-ip": "2001:db8::1",
        "x-forwarded-for": "192.0.2.1, 198.51.100.1",
        "user-agent": `agent-${"x".repeat(600)}`,
      },
    });
    const context = getRequestContext(request);

    expect(context.ipAddress).toBe("2001:db8::1");
    expect(context.userAgent).toHaveLength(512);
  });

  it("rejects malformed forwarded addresses", () => {
    const request = new NextRequest("http://localhost/api/test", {
      headers: {
        "x-real-ip": "not-an-ip",
        "x-forwarded-for": "also-not-an-ip",
      },
    });

    expect(getRequestContext(request).ipAddress).toBeNull();
  });
});
