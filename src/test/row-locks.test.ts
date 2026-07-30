import { describe, expect, it, vi } from "vitest";

import {
  lockSessionRow,
  lockSystemStateRow,
  lockUserRow,
  lockVehicleRow,
} from "@/server/db/row-locks";

function fakeRowLockClient() {
  const queryRaw = vi
    .fn<(template: TemplateStringsArray, value: string) => Promise<never[]>>()
    .mockResolvedValue([]);

  return {
    client: {
      $queryRaw: queryRaw,
    } as unknown as Parameters<typeof lockUserRow>[0],
    queryRaw,
  };
}

describe("parameterized MySQL row locks", () => {
  it("locks a user row with the ID as a query parameter", async () => {
    const { client, queryRaw } = fakeRowLockClient();

    await lockUserRow(client, "user_1");

    const [template, userId] = queryRaw.mock.calls[0] ?? [];
    const sql = Array.from(template as TemplateStringsArray)
      .join("?")
      .replace(/\s+/g, " ")
      .trim();
    expect(sql).toBe("SELECT `id` FROM `User` WHERE `id` = ? FOR UPDATE");
    expect(userId).toBe("user_1");
  });

  it("locks a session row with the ID as a query parameter", async () => {
    const { client, queryRaw } = fakeRowLockClient();

    await lockSessionRow(client, "session_1");

    const [template, sessionId] = queryRaw.mock.calls[0] ?? [];
    const sql = Array.from(template as TemplateStringsArray)
      .join("?")
      .replace(/\s+/g, " ")
      .trim();
    expect(sql).toBe("SELECT `id` FROM `Session` WHERE `id` = ? FOR UPDATE");
    expect(sessionId).toBe("session_1");
  });

  it("locks the fixed system state row with the ID as a query parameter", async () => {
    const { client, queryRaw } = fakeRowLockClient();

    await lockSystemStateRow(client, "global");

    const [template, stateId] = queryRaw.mock.calls[0] ?? [];
    const sql = Array.from(template as TemplateStringsArray)
      .join("?")
      .replace(/\s+/g, " ")
      .trim();
    expect(sql).toBe(
      "SELECT `id` FROM `SystemState` WHERE `id` = ? FOR UPDATE",
    );
    expect(stateId).toBe("global");
  });

  it("locks a vehicle row with the ID as a query parameter", async () => {
    const { client, queryRaw } = fakeRowLockClient();

    await lockVehicleRow(client, "vehicle_1");

    const [template, vehicleId] = queryRaw.mock.calls[0] ?? [];
    const sql = Array.from(template as TemplateStringsArray)
      .join("?")
      .replace(/\s+/g, " ")
      .trim();
    expect(sql).toBe("SELECT `id` FROM `Vehicle` WHERE `id` = ? FOR UPDATE");
    expect(vehicleId).toBe("vehicle_1");
  });
});
