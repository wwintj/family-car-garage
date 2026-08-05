import { describe, expect, it } from "vitest";

import {
  DASHBOARD_BUSINESS_TIME_ZONE,
  DASHBOARD_BUSINESS_UTC_OFFSET_MINUTES,
  formatDashboardDateTime,
  getDashboardPeriod,
  isWithinDashboardPeriod,
  normalizeDashboardRange,
} from "@/lib/dashboard-range";

describe("dashboard range normalization", () => {
  it.each([
    [undefined, "year"],
    ["month", "month"],
    ["year", "year"],
    ["all", "all"],
    ["week", "year"],
    ["", "year"],
    [" ", "year"],
    [["month", "year"], "year"],
    [["all"], "year"],
  ] as const)("normalizes %j to %s", (input, expected) => {
    expect(normalizeDashboardRange(input)).toBe(expected);
  });
});

describe("dashboard Asia/Shanghai business boundaries", () => {
  it("freezes the business time zone and UTC offset", () => {
    expect(DASHBOARD_BUSINESS_TIME_ZONE).toBe("Asia/Shanghai");
    expect(DASHBOARD_BUSINESS_UTC_OFFSET_MINUTES).toBe(480);
  });

  it("starts August exactly at the UTC+8 month boundary", () => {
    const period = getDashboardPeriod(
      "month",
      new Date("2026-07-31T16:00:00.000Z"),
    );

    expect(period.label).toBe("2026年8月");
    expect(period.start?.toISOString()).toBe("2026-07-31T16:00:00.000Z");
    expect(period.endExclusive?.toISOString()).toBe("2026-08-31T16:00:00.000Z");
  });

  it("keeps the preceding millisecond in July UTC+8", () => {
    const period = getDashboardPeriod(
      "month",
      new Date("2026-07-31T15:59:59.999Z"),
    );

    expect(period.label).toBe("2026年7月");
    expect(period.start?.toISOString()).toBe("2026-06-30T16:00:00.000Z");
    expect(period.endExclusive?.toISOString()).toBe("2026-07-31T16:00:00.000Z");
  });

  it("starts 2026 exactly at the UTC+8 year boundary", () => {
    const period = getDashboardPeriod(
      "year",
      new Date("2025-12-31T16:00:00.000Z"),
    );

    expect(period.label).toBe("2026年");
    expect(period.start?.toISOString()).toBe("2025-12-31T16:00:00.000Z");
    expect(period.endExclusive?.toISOString()).toBe("2026-12-31T16:00:00.000Z");
  });

  it("keeps the preceding millisecond in 2025 UTC+8", () => {
    const period = getDashboardPeriod(
      "year",
      new Date("2025-12-31T15:59:59.999Z"),
    );

    expect(period.label).toBe("2025年");
    expect(period.start?.toISOString()).toBe("2024-12-31T16:00:00.000Z");
    expect(period.endExclusive?.toISOString()).toBe("2025-12-31T16:00:00.000Z");
  });

  it("includes the month start and excludes its preceding millisecond", () => {
    const period = getDashboardPeriod(
      "month",
      new Date("2026-08-15T04:00:00.000Z"),
    );

    expect(
      isWithinDashboardPeriod(new Date("2026-07-31T15:59:59.999Z"), period),
    ).toBe(false);
    expect(
      isWithinDashboardPeriod(new Date("2026-07-31T16:00:00.000Z"), period),
    ).toBe(true);
  });

  it("includes the millisecond before month end and excludes the end", () => {
    const period = getDashboardPeriod(
      "month",
      new Date("2026-08-15T04:00:00.000Z"),
    );

    expect(
      isWithinDashboardPeriod(new Date("2026-08-31T15:59:59.999Z"), period),
    ).toBe(true);
    expect(
      isWithinDashboardPeriod(new Date("2026-08-31T16:00:00.000Z"), period),
    ).toBe(false);
  });

  it("uses inclusive-start and exclusive-end boundaries for the business year", () => {
    const period = getDashboardPeriod(
      "year",
      new Date("2026-08-15T04:00:00.000Z"),
    );

    expect(
      isWithinDashboardPeriod(new Date("2025-12-31T15:59:59.999Z"), period),
    ).toBe(false);
    expect(
      isWithinDashboardPeriod(new Date("2025-12-31T16:00:00.000Z"), period),
    ).toBe(true);
    expect(
      isWithinDashboardPeriod(new Date("2026-12-31T15:59:59.999Z"), period),
    ).toBe(true);
    expect(
      isWithinDashboardPeriod(new Date("2026-12-31T16:00:00.000Z"), period),
    ).toBe(false);
  });

  it("leaves the all-time range unbounded", () => {
    const period = getDashboardPeriod(
      "all",
      new Date("2026-08-15T04:00:00.000Z"),
    );

    expect(period).toEqual({
      range: "all",
      label: "全部时间",
      start: null,
      endExclusive: null,
    });
    expect(isWithinDashboardPeriod(new Date(0), period)).toBe(true);
    expect(
      isWithinDashboardPeriod(new Date("9999-12-31T00:00:00.000Z"), period),
    ).toBe(true);
  });

  it("formats recent record timestamps in Asia/Shanghai", () => {
    const formatted = formatDashboardDateTime("2026-07-31T16:00:00.000Z");

    expect(formatted).toContain("2026年8月1日");
    expect(formatted).toContain("00:00");
    expect(formatted).not.toContain("7月31日");
  });
});
