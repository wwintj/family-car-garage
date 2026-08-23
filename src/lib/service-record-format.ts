import { formatBusinessDateTime } from "@/lib/business-time";
import {
  dateTimeLocalToIso,
  formatCny,
  formatDecimal,
  isoToDateTimeLocal,
} from "@/lib/energy-record-format";

export function formatServiceDateTime(value: string): string {
  return formatBusinessDateTime(value);
}

export function formatServiceOdometer(value: string | null): string {
  return value === null ? "未填写" : `${formatDecimal(value)} km`;
}

export function formatServiceCost(value: string): string {
  return formatCny(value);
}

export { dateTimeLocalToIso, isoToDateTimeLocal };
