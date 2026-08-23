export const BUSINESS_TIME_ZONE = "Asia/Shanghai";
export const BUSINESS_UTC_OFFSET_MINUTES = 8 * 60;

const MILLISECONDS_PER_MINUTE = 60 * 1000;
const BUSINESS_UTC_OFFSET_MILLISECONDS =
  BUSINESS_UTC_OFFSET_MINUTES * MILLISECONDS_PER_MINUTE;
const BUSINESS_DATE_TIME_LOCAL_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/u;
const BUSINESS_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: BUSINESS_TIME_ZONE,
});

export function formatBusinessDateTime(value: string | Date): string {
  return BUSINESS_DATE_TIME_FORMATTER.format(
    typeof value === "string" ? new Date(value) : value,
  );
}

export function isoToBusinessDateTimeLocal(value: string): string {
  const instant = new Date(value);
  const businessCalendar = new Date(
    instant.getTime() + BUSINESS_UTC_OFFSET_MILLISECONDS,
  );

  return businessCalendar.toISOString().slice(0, 16);
}

export function businessDateTimeLocalToIso(value: string): string {
  const match = BUSINESS_DATE_TIME_LOCAL_PATTERN.exec(value);

  if (!match) {
    throw new RangeError("无效的业务日期时间");
  }

  const [, yearValue, monthValue, dayValue, hourValue, minuteValue] = match;
  const year = Number(yearValue);
  const month = Number(monthValue);
  const day = Number(dayValue);
  const hour = Number(hourValue);
  const minute = Number(minuteValue);
  const businessCalendar = new Date(0);

  businessCalendar.setUTCFullYear(year, month - 1, day);
  businessCalendar.setUTCHours(hour, minute, 0, 0);

  if (
    year === 0 ||
    businessCalendar.getUTCFullYear() !== year ||
    businessCalendar.getUTCMonth() !== month - 1 ||
    businessCalendar.getUTCDate() !== day ||
    businessCalendar.getUTCHours() !== hour ||
    businessCalendar.getUTCMinutes() !== minute
  ) {
    throw new RangeError("无效的业务日期时间");
  }

  return new Date(
    businessCalendar.getTime() - BUSINESS_UTC_OFFSET_MILLISECONDS,
  ).toISOString();
}
