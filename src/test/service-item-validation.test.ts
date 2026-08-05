import { describe, expect, it } from "vitest";

import {
  correctServiceItemSchema,
  createServiceItemSchema,
} from "@/server/service-items/service-item-validation";

const minimal = {
  category: "PART" as const,
  name: "机油滤芯",
  quantity: "1",
  unit: "个",
  source: "UNKNOWN" as const,
};

describe("service item create validation", () => {
  it("accepts the five-field minimum and normalizes missing optionals", () => {
    expect(createServiceItemSchema.parse(minimal)).toEqual({
      ...minimal,
      totalCost: null,
      brand: null,
      modelNumber: null,
      partNumber: null,
      supplierName: null,
      purchaseUrl: null,
      notes: null,
    });
  });

  it.each(["1", "1.5", "5.500", "9999999.999"])(
    "accepts quantity %s",
    (quantity) => {
      expect(
        createServiceItemSchema.safeParse({ ...minimal, quantity }).success,
      ).toBe(true);
    },
  );

  it.each(["0", "0.000", "-1", "1.2345", "1e3", "1,000", "10000000"])(
    "rejects quantity %s",
    (quantity) => {
      expect(
        createServiceItemSchema.safeParse({ ...minimal, quantity }).success,
      ).toBe(false);
    },
  );

  it.each([null, "", "0", "0.00", "12.34", "9999999999.99"])(
    "accepts total cost %s",
    (totalCost) => {
      expect(
        createServiceItemSchema.safeParse({ ...minimal, totalCost }).success,
      ).toBe(true);
    },
  );

  it("normalizes an empty total cost to null", () => {
    expect(
      createServiceItemSchema.parse({ ...minimal, totalCost: "" }).totalCost,
    ).toBeNull();
  });

  it.each(["-1", "1.234", "1e3", "1,000", "10000000000"])(
    "rejects total cost %s",
    (totalCost) => {
      expect(
        createServiceItemSchema.safeParse({ ...minimal, totalCost }).success,
      ).toBe(false);
    },
  );

  it.each(["http://example.com/part", "https://example.com/part"])(
    "accepts safe purchase URL %s",
    (purchaseUrl) => {
      expect(
        createServiceItemSchema.safeParse({ ...minimal, purchaseUrl }).success,
      ).toBe(true);
    },
  );

  it.each([
    "javascript:alert(1)",
    "data:text/plain,hello",
    "file:///tmp/part",
    "ftp://example.com/part",
    "/relative/part",
    "example.com/part",
  ])("rejects unsafe purchase URL %s", (purchaseUrl) => {
    expect(
      createServiceItemSchema.safeParse({ ...minimal, purchaseUrl }).success,
    ).toBe(false);
  });

  it("trims text and converts empty optional fields to null", () => {
    const parsed = createServiceItemSchema.parse({
      ...minimal,
      name: "  机油滤芯  ",
      unit: "  个  ",
      brand: "  曼牌  ",
      modelNumber: " ",
      purchaseUrl: " ",
    });

    expect(parsed).toMatchObject({
      name: "机油滤芯",
      unit: "个",
      brand: "曼牌",
      modelNumber: null,
      purchaseUrl: null,
    });
  });

  it("rejects sentinels, overlong fields, URLs, and unknown keys", () => {
    expect(
      createServiceItemSchema.safeParse({ ...minimal, name: "OTHER" }).success,
    ).toBe(false);
    expect(
      createServiceItemSchema.safeParse({ ...minimal, unit: "OTHER" }).success,
    ).toBe(false);
    expect(
      createServiceItemSchema.safeParse({ ...minimal, brand: "x".repeat(81) })
        .success,
    ).toBe(false);
    expect(
      createServiceItemSchema.safeParse({
        ...minimal,
        purchaseUrl: `https://x.test/${"x".repeat(2040)}`,
      }).success,
    ).toBe(false);
    expect(
      createServiceItemSchema.safeParse({ ...minimal, extra: true }).success,
    ).toBe(false);
  });
});

describe("service item correction validation", () => {
  it("requires a trimmed correction reason", () => {
    expect(
      correctServiceItemSchema.safeParse({
        ...minimal,
        correctionReason: "  更正型号  ",
      }).success,
    ).toBe(true);
    expect(
      correctServiceItemSchema.safeParse({ ...minimal, correctionReason: " " })
        .success,
    ).toBe(false);
  });
});
