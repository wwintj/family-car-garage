import {
  dateTimeLocalToIso,
  formatCny,
  formatDecimal,
  isoToDateTimeLocal,
} from "@/lib/energy-record-format";

const SERVICE_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatServiceDateTime(value: string): string {
  return SERVICE_DATE_TIME_FORMATTER.format(new Date(value));
}

export function formatServiceOdometer(value: string | null): string {
  return value === null ? "未填写" : `${formatDecimal(value)} km`;
}

export function formatServiceCost(value: string): string {
  return formatCny(value);
}

export { dateTimeLocalToIso, isoToDateTimeLocal };
