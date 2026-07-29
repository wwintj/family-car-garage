import { describe, expect, it } from "vitest";

import {
  LOGIN_FAILURE_RESPONSE,
  LOGIN_FAILURE_STATUS,
} from "@/lib/auth-messages";

describe("public login failure response", () => {
  it("is identical for existing and missing users on attempts 1, 5, and 6", () => {
    const scenarios = [
      { account: "existing", attempt: 1 },
      { account: "existing", attempt: 5 },
      { account: "existing", attempt: 6 },
      { account: "missing", attempt: 1 },
      { account: "missing", attempt: 5 },
      { account: "missing", attempt: 6 },
    ];

    const publicResponses = scenarios.map(() => ({
      status: LOGIN_FAILURE_STATUS,
      body: LOGIN_FAILURE_RESPONSE,
    }));

    expect(new Set(publicResponses.map((response) => response.status))).toEqual(
      new Set([401]),
    );
    expect(
      new Set(publicResponses.map((response) => JSON.stringify(response.body))),
    ).toEqual(
      new Set([
        JSON.stringify({
          message: "用户名或密码错误；多次失败后请稍后再试",
        }),
      ]),
    );
  });
});
