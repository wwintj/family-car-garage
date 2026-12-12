import { ShieldAlert } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/forms/form-controls";
import type { TermAlertDto } from "@/lib/warranty-types";

function remaining(alert: TermAlertDto): string {
  const parts: string[] = [];
  if (alert.daysLeft !== null) {
    parts.push(
      alert.daysLeft > 0
        ? `${alert.endsOn}（还有 ${alert.daysLeft} 天）`
        : alert.daysLeft === 0
          ? `${alert.endsOn}（今天）`
          : `${alert.endsOn}（已过 ${-alert.daysLeft} 天）`,
    );
  }
  if (alert.kmLeft !== null) {
    const km = Math.trunc(Number(alert.kmLeft));
    parts.push(
      km >= 0
        ? `还剩 ${km.toLocaleString("zh-CN")} 公里`
        : `已超 ${(-km).toLocaleString("zh-CN")} 公里`,
    );
  }
  return parts.join(" · ");
}

/**
 * Expiring and recently expired warranties and packages. Computed on read;
 * there is no push notification for these (planned for M12).
 */
export function TermAlerts({
  alerts,
  title = "质保与套餐到期",
}: {
  alerts: TermAlertDto[];
  title?: string;
}) {
  if (alerts.length === 0) return null;

  return (
    <section
      aria-labelledby="term-alerts-heading"
      className="border-border bg-surface mt-6 rounded-xl border p-4 shadow-sm sm:p-5"
    >
      <h2
        className="text-foreground flex items-center gap-2 font-semibold"
        id="term-alerts-heading"
      >
        <ShieldAlert aria-hidden="true" className="text-primary size-5" />
        {title}
      </h2>
      <ul className="mt-3 space-y-2">
        {alerts.map((alert) => (
          <li key={`${alert.kind}-${alert.id}`}>
            <Link
              className="border-border hover:border-primary flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 transition-colors"
              href={`/dashboard/vehicles/${encodeURIComponent(alert.vehicleId)}/warranty`}
            >
              <span className="min-w-0">
                <span className="text-foreground block font-medium break-words">
                  {alert.vehicleName} · {alert.title}
                </span>
                <span className="text-muted-foreground block text-sm">
                  {alert.kind === "WARRANTY" ? "质保" : "套餐"}
                  {remaining(alert) ? ` · ${remaining(alert)}` : ""}
                  {alert.unconfirmed ? " · 待核实合同" : ""}
                </span>
              </span>
              <Badge tone={alert.state === "EXPIRED" ? "danger" : "primary"}>
                {alert.state === "EXPIRED" ? "已过期" : "即将到期"}
              </Badge>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
