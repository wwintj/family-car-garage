import { formatCny } from "@/lib/energy-record-format";

const SERVICE_ITEM_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatServiceItemQuantity(value: string): string {
  if (!value.includes(".")) {
    return value;
  }

  const normalized = value.replace(/0+$/, "").replace(/\.$/, "");
  return normalized || "0";
}

export function formatServiceItemCost(value: string | null): string {
  return value === null ? "费用未填写" : formatCny(value);
}

export function formatServiceItemCreatedAt(value: string): string {
  return SERVICE_ITEM_DATE_TIME_FORMATTER.format(new Date(value));
}

export function getSafePurchaseUrl(value: string | null): string | null {
  if (value === null) {
    return null;
  }

  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}
