import { describe, expect, it } from "vitest";

import {
  loginRequestSchema,
  normalizeUsername,
  usernameSchema,
} from "@/server/auth/validation";

describe("authentication input validation", () => {
  it("normalizes usernames before validation", () => {
    expect(normalizeUsername("  Family.Admin  ")).toBe("family.admin");
    expect(usernameSchema.parse("  Family_Admin-1  ")).toBe("family_admin-1");
  });

  it("rejects invalid usernames", () => {
    expect(usernameSchema.safeParse("ab").success).toBe(false);
    expect(usernameSchema.safeParse("family admin").success).toBe(false);
    expect(usernameSchema.safeParse("管理员").success).toBe(false);
  });

  it("validates login requests without changing password characters", () => {
    const result = loginRequestSchema.parse({
      username: "  OWNER  ",
      password: "\ncorrect horse battery staple\n",
    });

    expect(result).toEqual({
      username: "owner",
      password: "correct horse battery staple",
    });
  });

  it("rejects extra login request fields", () => {
    expect(
      loginRequestSchema.safeParse({
        username: "owner",
        password: "correct horse battery staple",
        email: "not-used@example.test",
      }).success,
    ).toBe(false);
  });
});
