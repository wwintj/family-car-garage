import { describe, expect, it } from "vitest";

import {
  resetLoginState,
  transitionLoginFailure,
} from "@/server/auth/login-state";

const NOW = new Date("2030-01-01T00:00:00.000Z");

describe("login state transitions under a held user row lock", () => {
  it("starts a new failure cycle after the previous lock expires", () => {
    expect(
      transitionLoginFailure(
        {
          failedLoginCount: 5,
          lockedUntil: new Date(NOW.getTime() - 1),
        },
        NOW,
      ),
    ).toEqual({
      failedLoginCount: 1,
      lockedUntil: null,
      locked: false,
    });
  });

  it("locks the account for 15 minutes on the fifth failure", () => {
    expect(
      transitionLoginFailure(
        {
          failedLoginCount: 4,
          lockedUntil: null,
        },
        NOW,
      ),
    ).toEqual({
      failedLoginCount: 5,
      lockedUntil: new Date("2030-01-01T00:15:00.000Z"),
      locked: true,
    });
  });

  it("resets failure state after a successful login", () => {
    expect(resetLoginState()).toEqual({
      failedLoginCount: 0,
      lockedUntil: null,
    });
  });

  it("derives a new immutable state instead of mutating a stale snapshot", () => {
    const snapshot = {
      failedLoginCount: 2,
      lockedUntil: null,
    };

    expect(transitionLoginFailure(snapshot, NOW).failedLoginCount).toBe(3);
    expect(snapshot.failedLoginCount).toBe(2);
  });
});
