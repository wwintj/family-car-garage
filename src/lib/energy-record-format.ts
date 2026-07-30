const CNY_FORMATTER = new Intl.NumberFormat("zh-CN", {
  style: "currency",
  currency: "CNY",
});

const LOCAL_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatCny(value: string): string {
  return CNY_FORMATTER.format(Number(value));
}

export function formatDecimal(value: string): string {
  return value.includes(".")
    ? value.replace(/\.?0+$/, (suffix) => (suffix.startsWith(".") ? "" : ""))
    : value;
}

export function formatEnergyDateTime(value: string): string {
  return LOCAL_DATE_TIME_FORMATTER.format(new Date(value));
}

export function isoToDateTimeLocal(value: string): string {
  const date = new Date(value);
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

export function dateTimeLocalToIso(value: string): string {
  return new Date(value).toISOString();
}
