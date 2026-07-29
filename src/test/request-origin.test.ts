import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { isTrustedRequestOrigin } from "@/server/auth/request-origin";

function request(
  url: string,
  origin?: string,
  forwardedHeaders: Record<string, string> = {},
) {
  return new NextRequest(url, {
    method: "POST",
    headers: {
      ...(origin ? { origin } : {}),
      ...forwardedHeaders,
    },
  });
}

describe("authentication request canonical origin", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("accepts only the canonical HTTPS origin in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "https://car.zhec.org/");

    expect(
      isTrustedRequestOrigin(
        request(
          "http://127.0.0.1:4000/api/auth/logout",
          "https://car.zhec.org",
        ),
      ),
    ).toBe(true);
    expect(
      isTrustedRequestOrigin(
        request(
          "http://127.0.0.1:4000/api/auth/logout",
          "https://wrong.example",
        ),
      ),
    ).toBe(false);
    expect(
      isTrustedRequestOrigin(
        request("http://127.0.0.1:4000/api/auth/logout", "http://car.zhec.org"),
      ),
    ).toBe(false);
  });

  it("ignores malicious forwarded headers in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "https://car.zhec.org");

    expect(
      isTrustedRequestOrigin(
        request(
          "http://127.0.0.1:4000/api/auth/logout",
          "https://evil.example",
          {
            host: "evil.example",
            "x-forwarded-host": "car.zhec.org",
            "x-forwarded-proto": "https",
          },
        ),
      ),
    ).toBe(false);
  });

  it("allows the current local HTTP origin outside production", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("APP_URL", "http://localhost:3000/");

    expect(
      isTrustedRequestOrigin(
        request(
          "http://localhost:4000/api/auth/logout",
          "http://localhost:4000",
        ),
      ),
    ).toBe(true);
    expect(
      isTrustedRequestOrigin(
        request(
          "http://127.0.0.1:4000/api/auth/logout",
          "http://localhost:3000",
        ),
      ),
    ).toBe(true);
  });

  it("rejects a missing or malformed Origin", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "https://car.zhec.org");

    expect(
      isTrustedRequestOrigin(request("http://127.0.0.1:4000/api/auth/logout")),
    ).toBe(false);
    expect(
      isTrustedRequestOrigin(
        request("http://127.0.0.1:4000/api/auth/logout", "not-an-origin"),
      ),
    ).toBe(false);
  });
});
