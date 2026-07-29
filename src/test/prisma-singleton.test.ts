import { describe, expect, it, vi } from "vitest";

import { getOrCreateSingleton } from "@/server/db/lazy-singleton";

describe("Prisma process singleton primitive", () => {
  it("lazily creates one instance and returns the same reference", () => {
    const factory = vi.fn(() => ({ client: "application-prisma" }));
    const holder: { value?: ReturnType<typeof factory> } = {};

    const first = getOrCreateSingleton(holder, factory);
    const second = getOrCreateSingleton(holder, factory);

    expect(first).toBe(second);
    expect(factory).toHaveBeenCalledTimes(1);
  });
});
