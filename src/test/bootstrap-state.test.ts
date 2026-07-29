import { describe, expect, it } from "vitest";

import {
  isSuperAdminBootstrapBlocked,
  SYSTEM_STATE_ID,
} from "@/server/auth/bootstrap-state";

describe("super administrator bootstrap state", () => {
  it("uses the fixed singleton ID", () => {
    expect(SYSTEM_STATE_ID).toBe("global");
  });

  it("allows only a pristine state without an existing super administrator", () => {
    const pristine = {
      superAdminBootstrappedAt: null,
      superAdminUserId: null,
    };

    expect(isSuperAdminBootstrapBlocked(pristine, false)).toBe(false);
    expect(isSuperAdminBootstrapBlocked(pristine, true)).toBe(true);
  });

  it("blocks bootstrap after either state marker is populated", () => {
    expect(
      isSuperAdminBootstrapBlocked(
        {
          superAdminBootstrappedAt: new Date(),
          superAdminUserId: null,
        },
        false,
      ),
    ).toBe(true);
    expect(
      isSuperAdminBootstrapBlocked(
        {
          superAdminBootstrappedAt: null,
          superAdminUserId: "user_1",
        },
        false,
      ),
    ).toBe(true);
  });
});
