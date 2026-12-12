import { ArrowLeft } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/forms/form-controls";
import {
  MAINTENANCE_EVENT_KIND_LABELS,
  type MaintenanceEventKindName,
} from "@/lib/maintenance-types";
import { formatQuantity } from "@/lib/inventory-math";
import {
  INSTALLATION_ACTION_LABELS,
  type VehiclePartActivityDto,
} from "@/lib/inventory-types";
import type { PartsHistoryDto } from "@/lib/reminder-types";

const SOURCE_LABELS = {
  SERVICE_PROVIDER: "服务商提供",
  SELF_PURCHASED: "自购",
  UNKNOWN: "来源未知",
} as const;

function formatKm(value: string | null): string {
  return value === null
    ? "里程未记录"
    : `${Number(value).toLocaleString("zh-CN", { maximumFractionDigits: 1 })} 公里`;
}

function describeDate(value: string | null, precision: string): string {
  if (value === null) return "日期未知";
  if (precision === "MONTH") return value.slice(0, 7);
  if (precision === "YEAR") return `${value.slice(0, 4)} 年`;
  return value;
}

/** Read-only history: built from service records and maintenance events. */
export function PartsHistoryPage({
  data,
  activity,
}: {
  data: PartsHistoryDto;
  activity: VehiclePartActivityDto;
}) {
  const vehicleHref = `/dashboard/vehicles/${encodeURIComponent(data.vehicle.id)}`;

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Link
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm"
        href={vehicleHref}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        返回车辆
      </Link>
      <header className="mt-4">
        <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
          零部件履历
        </h1>
        <p className="text-muted-foreground mt-2">
          {data.vehicle.name} · 由维修记录明细、保养记录和零件库存的领用 /
          安装记录自动汇总，只读；要修改请到原记录更正。
        </p>
      </header>

      <section aria-labelledby="parts-heading" className="mt-6">
        <h2 className="text-foreground font-semibold" id="parts-heading">
          零件与耗材（{data.parts.length}）
        </h2>
        {data.parts.length === 0 ? (
          <p className="text-muted-foreground mt-2 text-sm">
            维修记录里还没有零件或耗材明细。
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {data.parts.map((part) => (
              <li
                className="border-border bg-surface rounded-xl border p-4"
                key={`${part.name}|${part.partNumber ?? ""}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-foreground font-medium">{part.name}</h3>
                  {part.partNumber ? (
                    <span className="text-muted-foreground text-xs">
                      零件号 {part.partNumber}
                    </span>
                  ) : null}
                  <Badge>{part.entries.length} 次</Badge>
                </div>
                <ol className="mt-2 space-y-1.5">
                  {part.entries.map((entry, index) => (
                    <li
                      className="text-muted-foreground text-sm"
                      key={`${entry.serviceRecordId}-${index}`}
                    >
                      <span className="text-foreground">
                        {entry.occurredOn}
                      </span>{" "}
                      · {formatKm(entry.odometerKm)} · {entry.quantity}{" "}
                      {entry.unit}
                      {entry.brand || entry.modelNumber
                        ? ` · ${[entry.brand, entry.modelNumber].filter(Boolean).join(" ")}`
                        : ""}{" "}
                      · {SOURCE_LABELS[entry.source]} ·{" "}
                      <Link
                        className="text-primary hover:underline"
                        href={`${vehicleHref}/service`}
                      >
                        {entry.serviceTitle}
                      </Link>
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="catalog-heading" className="mt-8">
        <h2 className="text-foreground font-semibold" id="catalog-heading">
          库存零件领用与安装
        </h2>
        {activity.issues.length === 0 && activity.installations.length === 0 ? (
          <p className="text-muted-foreground mt-2 text-sm">
            还没有从零件库存领用到这辆车或安装的记录。
          </p>
        ) : (
          <ul className="border-border bg-surface divide-border mt-3 divide-y rounded-xl border">
            {activity.installations.map((installation) => (
              <li className="p-3 text-sm" key={`i-${installation.id}`}>
                <span
                  className={
                    installation.voided
                      ? "text-muted-foreground line-through"
                      : "text-foreground"
                  }
                >
                  {installation.performedOn} ·{" "}
                  {INSTALLATION_ACTION_LABELS[installation.action]}{" "}
                  <Link
                    className="text-primary hover:underline"
                    href={`/dashboard/parts/${encodeURIComponent(installation.partId)}`}
                  >
                    {installation.partName}
                  </Link>
                  {installation.position ? ` · ${installation.position}` : ""}
                </span>
                <span className="text-muted-foreground">
                  {" "}
                  · {formatKm(installation.odometerKm)}
                  {installation.voided ? " · 已作废" : ""}
                </span>
              </li>
            ))}
            {activity.issues.map((issue) => (
              <li className="p-3 text-sm" key={`o-${issue.operationId}`}>
                <span
                  className={
                    issue.reversed
                      ? "text-muted-foreground line-through"
                      : "text-foreground"
                  }
                >
                  {issue.occurredOn} · 领用{" "}
                  <Link
                    className="text-primary hover:underline"
                    href={`/dashboard/parts/${encodeURIComponent(issue.partId)}`}
                  >
                    {issue.partName}
                  </Link>{" "}
                  {formatQuantity(issue.quantity)} {issue.stockUnit}
                </span>
                <span className="text-muted-foreground">
                  {" "}
                  · {formatKm(issue.odometerKm)}
                  {issue.reversed ? " · 已冲销" : ""}
                </span>
                {issue.serviceRecordId ? (
                  <>
                    <span className="text-muted-foreground"> · </span>
                    <Link
                      className="text-primary hover:underline"
                      href={`${vehicleHref}/service/${encodeURIComponent(issue.serviceRecordId)}`}
                    >
                      维修工单
                    </Link>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="upkeep-heading" className="mt-8">
        <h2 className="text-foreground font-semibold" id="upkeep-heading">
          保养项目记录
        </h2>
        {data.maintenance.length === 0 ? (
          <p className="text-muted-foreground mt-2 text-sm">
            还没有保养完成记录。
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {data.maintenance.map((rule) => (
              <li
                className="border-border bg-surface rounded-xl border p-4"
                key={rule.ruleId}
              >
                <h3 className="text-foreground font-medium">
                  <Link
                    className="hover:underline"
                    href={`${vehicleHref}/maintenance`}
                  >
                    {rule.itemName}
                  </Link>
                </h3>
                <ol className="mt-2 space-y-1">
                  {rule.entries.map((entry) => (
                    <li
                      className="text-muted-foreground text-sm"
                      key={entry.eventId}
                    >
                      <span className="text-foreground">
                        {describeDate(entry.performedOn, entry.datePrecision)}
                      </span>{" "}
                      ·{" "}
                      {MAINTENANCE_EVENT_KIND_LABELS[
                        entry.kind as MaintenanceEventKindName
                      ] ?? entry.kind}{" "}
                      · {formatKm(entry.odometerKm)}
                      {entry.serviceRecordId ? " · 关联维修记录" : ""}
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
