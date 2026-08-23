import { describe, expect, it } from "vitest";

import { formatDecimal } from "@/lib/energy-record-format";

describe("formatDecimal", () => {
  it.each([
    ["0", "0"],
    ["1", "1"],
    ["10", "10"],
    ["50", "50"],
    ["100", "100"],
    ["1000", "1000"],
  ])("keeps integer string %s unchanged", (input, expected) => {
    expect(formatDecimal(input)).toBe(expected);
  });

  it.each([
    ["0.0", "0"],
    ["0.00", "0"],
    ["0.000", "0"],
    ["1.0", "1"],
    ["1.00", "1"],
    ["1.000", "1"],
    ["10.0", "10"],
    ["10.00", "10"],
    ["100.000", "100"],
  ])("removes an all-zero fractional part from %s", (input, expected) => {
    expect(formatDecimal(input)).toBe(expected);
  });

  it.each([
    ["20.50", "20.5"],
    ["20.500", "20.5"],
    ["20.050", "20.05"],
    ["0.10", "0.1"],
    ["0.100", "0.1"],
    ["0.010", "0.01"],
    ["123.4500", "123.45"],
  ])("removes only trailing fractional zeros from %s", (input, expected) => {
    expect(formatDecimal(input)).toBe(expected);
  });

  it.each([
    ["20.05", "20.05"],
    ["20.005", "20.005"],
    ["0.001", "0.001"],
    ["12345678901234567890.0100", "12345678901234567890.01"],
  ])("preserves significant digits in %s", (input, expected) => {
    expect(formatDecimal(input)).toBe(expected);
  });

  it.each([
    ["-10", "-10"],
    ["-10.00", "-10"],
    ["-10.50", "-10.5"],
  ])("preserves the sign for %s", (input, expected) => {
    expect(formatDecimal(input)).toBe(expected);
  });
});
