import { describe, expect, it } from "vitest";

import {
  BUSINESS_TIME_ZONE,
  BUSINESS_UTC_OFFSET_MINUTES,
  businessDateTimeLocalToIso,
  formatBusinessDateTime,
  isoToBusinessDateTimeLocal,
} from "@/lib/business-time";
import { formatDashboardDateTime } from "@/lib/dashboard-range";
import { formatEnergyDateTime } from "@/lib/energy-record-format";
import { formatServiceItemCreatedAt } from "@/lib/service-item-format";
import { formatServiceDateTime } from "@/lib/service-record-format";

describe("business time constants", () => {
  it("uses Asia/Shanghai with a fixed UTC+8 offset", () => {
    expect(BUSINESS_TIME_ZONE).toBe("Asia/Shanghai");
    expect(BUSINESS_UTC_OFFSET_MINUTES).toBe(480);
  });
});

describe("ISO to Shanghai datetime-local", () => {
  it.each([
    ["2026-07-31T16:00:00.000Z", "2026-08-01T00:00"],
    ["2026-08-01T01:30:00.000Z", "2026-08-01T09:30"],
    ["2025-12-31T16:00:00.000Z", "2026-01-01T00:00"],
    ["2026-01-01T00:00:00.000Z", "2026-01-01T08:00"],
  ])("converts %s to %s", (input, expected) => {
    expect(isoToBusinessDateTimeLocal(input)).toBe(expected);
  });
});

describe("Shanghai datetime-local to ISO", () => {
  it.each([
    ["2026-08-01T00:00", "2026-07-31T16:00:00.000Z"],
    ["2026-08-01T09:30", "2026-08-01T01:30:00.000Z"],
    ["2026-01-01T00:00", "2025-12-31T16:00:00.000Z"],
    ["2026-12-31T23:59", "2026-12-31T15:59:00.000Z"],
  ])("converts %s to %s", (input, expected) => {
    expect(businessDateTimeLocalToIso(input)).toBe(expected);
  });

  it.each(["2026-01-01T00:00", "2026-08-01T09:30", "2026-12-31T23:59"])(
    "round-trips %s at minute precision",
    (input) => {
      expect(
        isoToBusinessDateTimeLocal(businessDateTimeLocalToIso(input)),
      ).toBe(input);
    },
  );

  it.each([
    "2026-13-01T10:00",
    "2026-00-01T10:00",
    "2026-02-30T10:00",
    "2026-08-32T10:00",
    "2026-08-01T24:00",
    "2026-08-01T10:60",
    "2026/08/01 10:00",
    "2025-02-29T10:00",
    "2026-8-01T10:00",
    "2026-08-01T10:00:00",
    "2026-08-01T10:00Z",
    " 2026-08-01T10:00",
    "2026-08-01T10:00 ",
    "0000-08-01T10:00",
    "abc",
    "",
  ])("rejects invalid datetime-local input %j", (input) => {
    expect(() => businessDateTimeLocalToIso(input)).toThrow(
      "无效的业务日期时间",
    );
  });

  it("accepts leap-day input without normalizing it", () => {
    expect(businessDateTimeLocalToIso("2024-02-29T10:00")).toBe(
      "2024-02-29T02:00:00.000Z",
    );
  });

  it("handles years below 100 without applying the Date.UTC 1900 offset", () => {
    expect(businessDateTimeLocalToIso("0099-08-01T09:30")).toBe(
      "0099-08-01T01:30:00.000Z",
    );
  });
});

describe("exact UTC+8 boundaries", () => {
  it.each([
    ["2026-07-31T16:00:00.000Z", "2026-08-01T00:00"],
    ["2026-07-31T15:59:00.000Z", "2026-07-31T23:59"],
    ["2025-12-31T16:00:00.000Z", "2026-01-01T00:00"],
  ])("keeps %s on the expected business boundary", (input, expected) => {
    expect(isoToBusinessDateTimeLocal(input)).toBe(expected);
  });
});

describe("business DateTime display", () => {
  it("formats an instant in Asia/Shanghai", () => {
    const formatted = formatBusinessDateTime("2026-07-31T16:00:00.000Z");

    expect(formatted).toContain("2026年8月1日");
    expect(formatted).toContain("00:00");
  });

  it.each([
    ["Energy", formatEnergyDateTime],
    ["Service", formatServiceDateTime],
    ["Service Item", formatServiceItemCreatedAt],
    ["Dashboard", formatDashboardDateTime],
  ])("keeps the %s formatter on Shanghai business time", (_, formatter) => {
    expect(formatter("2026-07-31T16:00:00.000Z")).toBe(
      formatBusinessDateTime("2026-07-31T16:00:00.000Z"),
    );
  });
});
