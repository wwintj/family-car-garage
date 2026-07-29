import { describe, expect, it } from "vitest";

import { parseAppEnvironment } from "@/lib/env";

describe("APP_URL environment policy", () => {
  it("requires an explicit APP_URL in production", () => {
    expect(() => parseAppEnvironment({ NODE_ENV: "production" })).toThrow(
      "APP_URL is required in production",
    );
  });

  it("requires production APP_URL to use HTTPS", () => {
    expect(() =>
      parseAppEnvironment({
        NODE_ENV: "production",
        APP_URL: "http://car.zhec.org",
      }),
    ).toThrow("APP_URL must use https in production");
  });

  it("rejects local production hostnames", () => {
    for (const appUrl of [
      "https://localhost",
      "https://127.0.0.1",
      "https://[::1]",
    ]) {
      expect(() =>
        parseAppEnvironment({
          NODE_ENV: "production",
          APP_URL: appUrl,
        }),
      ).toThrow("APP_URL must not use a local hostname in production");
    }
  });

  it("accepts the canonical production HTTPS URL", () => {
    expect(
      parseAppEnvironment({
        NODE_ENV: "production",
        APP_URL: "https://car.zhec.org",
      }),
    ).toEqual({
      NODE_ENV: "production",
      APP_URL: "https://car.zhec.org/",
      canonicalOrigin: "https://car.zhec.org",
    });
  });

  it("defaults to localhost only outside production", () => {
    expect(parseAppEnvironment({ NODE_ENV: "development" })).toEqual({
      NODE_ENV: "development",
      APP_URL: "http://localhost:3000/",
      canonicalOrigin: "http://localhost:3000",
    });
  });
});
