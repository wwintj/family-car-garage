import { describe, expect, it } from "vitest";

import { HEALTH_RESPONSE } from "@/lib/constants";

describe("health response", () => {
  it("exposes only the stable service status fields", () => {
    expect(HEALTH_RESPONSE).toEqual({
      status: "ok",
      service: "family-car-garage",
    });
    expect(Object.keys(HEALTH_RESPONSE)).toHaveLength(2);
  });
});
