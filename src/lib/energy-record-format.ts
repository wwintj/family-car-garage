import {
  businessDateTimeLocalToIso,
  formatBusinessDateTime,
  isoToBusinessDateTimeLocal,
} from "@/lib/business-time";

const CNY_FORMATTER = new Intl.NumberFormat("zh-CN", {
  style: "currency",
  currency: "CNY",
});

export function formatCny(value: string): string {
  return CNY_FORMATTER.format(Number(value));
}

export function formatDecimal(value: string): string {
  if (!value.includes(".")) {
    return value;
  }

  return value.replace(/0+$/, "").replace(/\.$/, "");
}

export function formatEnergyDateTime(value: string): string {
  return formatBusinessDateTime(value);
}

export function isoToDateTimeLocal(value: string): string {
  return isoToBusinessDateTimeLocal(value);
}

export function dateTimeLocalToIso(value: string): string {
  return businessDateTimeLocalToIso(value);
}
