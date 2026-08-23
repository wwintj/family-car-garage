import {
  BUSINESS_UTC_OFFSET_MINUTES,
  formatBusinessDateTime,
} from "@/lib/business-time";

export type DashboardRange = "month" | "year" | "all";

export {
  BUSINESS_TIME_ZONE as DASHBOARD_BUSINESS_TIME_ZONE,
  BUSINESS_UTC_OFFSET_MINUTES as DASHBOARD_BUSINESS_UTC_OFFSET_MINUTES,
} from "@/lib/business-time";

const MILLISECONDS_PER_MINUTE = 60 * 1000;
const DASHBOARD_BUSINESS_UTC_OFFSET_MILLISECONDS =
  BUSINESS_UTC_OFFSET_MINUTES * MILLISECONDS_PER_MINUTE;

export type DashboardPeriod = {
  range: DashboardRange;
  label: string;
  start: Date | null;
  endExclusive: Date | null;
};

const DASHBOARD_RANGES = new Set<DashboardRange>(["month", "year", "all"]);

export function normalizeDashboardRange(
  value: string | readonly string[] | undefined,
): DashboardRange {
  return typeof value === "string" &&
    DASHBOARD_RANGES.has(value as DashboardRange)
    ? (value as DashboardRange)
    : "year";
}

export function getDashboardPeriod(
  range: DashboardRange,
  now = new Date(),
): DashboardPeriod {
  if (range === "all") {
    return {
      range,
      label: "全部时间",
      start: null,
      endExclusive: null,
    };
  }

  const businessNow = new Date(
    now.getTime() + DASHBOARD_BUSINESS_UTC_OFFSET_MILLISECONDS,
  );
  const year = businessNow.getUTCFullYear();

  if (range === "month") {
    const month = businessNow.getUTCMonth();

    return {
      range,
      label: `${year}年${month + 1}月`,
      start: new Date(
        Date.UTC(year, month, 1) - DASHBOARD_BUSINESS_UTC_OFFSET_MILLISECONDS,
      ),
      endExclusive: new Date(
        Date.UTC(year, month + 1, 1) -
          DASHBOARD_BUSINESS_UTC_OFFSET_MILLISECONDS,
      ),
    };
  }

  return {
    range,
    label: `${year}年`,
    start: new Date(
      Date.UTC(year, 0, 1) - DASHBOARD_BUSINESS_UTC_OFFSET_MILLISECONDS,
    ),
    endExclusive: new Date(
      Date.UTC(year + 1, 0, 1) - DASHBOARD_BUSINESS_UTC_OFFSET_MILLISECONDS,
    ),
  };
}

export function isWithinDashboardPeriod(
  occurredAt: Date,
  period: Pick<DashboardPeriod, "start" | "endExclusive">,
): boolean {
  return (
    (period.start === null || occurredAt >= period.start) &&
    (period.endExclusive === null || occurredAt < period.endExclusive)
  );
}

export function formatDashboardDateTime(value: string | Date): string {
  return formatBusinessDateTime(value);
}
