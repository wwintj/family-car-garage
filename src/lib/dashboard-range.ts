export type DashboardRange = "month" | "year" | "all";

export const DASHBOARD_BUSINESS_TIME_ZONE = "Asia/Shanghai";
export const DASHBOARD_BUSINESS_UTC_OFFSET_MINUTES = 8 * 60;

const MILLISECONDS_PER_MINUTE = 60 * 1000;
const DASHBOARD_BUSINESS_UTC_OFFSET_MILLISECONDS =
  DASHBOARD_BUSINESS_UTC_OFFSET_MINUTES * MILLISECONDS_PER_MINUTE;
const DASHBOARD_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: DASHBOARD_BUSINESS_TIME_ZONE,
});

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
  return DASHBOARD_DATE_TIME_FORMATTER.format(
    typeof value === "string" ? new Date(value) : value,
  );
}
