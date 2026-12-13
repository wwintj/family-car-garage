import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/forms/form-controls";
import { PlanSummary } from "@/components/maintenance/vehicle-maintenance-page";
import { buttonVariants } from "@/components/ui/button";
import {
  PLAN_STATUS_LABELS,
  PLAN_STATUS_TONE as STATUS_TONE,
} from "@/lib/maintenance-types";
import type { CalendarDto, PlanItemDto } from "@/lib/reminder-types";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

function shiftMonth(month: string, delta: number): string {
  const [year, value] = month.split("-").map(Number) as [number, number];
  const date = new Date(Date.UTC(year, value - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

/** Monday-first grid cells for the month; null pads the first week. */
function monthCells(month: string): Array<string | null> {
  const [year, value] = month.split("-").map(Number) as [number, number];
  const first = new Date(Date.UTC(year, value - 1, 1));
  const days = new Date(Date.UTC(year, value, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells: Array<string | null> = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= days; day += 1) {
    cells.push(`${month}-${String(day).padStart(2, "0")}`);
  }
  return cells;
}

function planHref(item: PlanItemDto): string {
  return `/dashboard/vehicles/${encodeURIComponent(item.vehicleId)}/maintenance`;
}

function ItemChip({ item }: { item: PlanItemDto }) {
  const tone = STATUS_TONE[item.plan.status];
  return (
    <Link
      className={cn(
        "block truncate rounded-md px-1.5 py-0.5 text-xs font-medium",
        tone === "danger" && "bg-danger-soft text-danger",
        tone === "primary" && "bg-primary-soft text-primary",
        tone === "success" && "bg-success-soft text-success",
        tone === "neutral" && "bg-surface-soft text-muted-foreground",
      )}
      href={planHref(item)}
      title={`${item.vehicleName} · ${item.itemName}`}
    >
      {item.vehicleName} · {item.itemName}
    </Link>
  );
}

function ItemList({
  title,
  description,
  items,
}: {
  title: string;
  description: string;
  items: PlanItemDto[];
}) {
  if (items.length === 0) return null;
  return (
    <section className="mt-6">
      <h2 className="text-foreground font-semibold">
        {title}（{items.length}）
      </h2>
      <p className="text-muted-foreground mt-1 text-sm">{description}</p>
      <ul className="mt-3 space-y-2">
        {items.map((item) => (
          <li
            className="border-border bg-surface rounded-xl border p-4"
            key={`${item.vehicleId}-${item.ruleId}`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <Link
                className="text-foreground font-medium hover:underline"
                href={planHref(item)}
              >
                {item.vehicleName} · {item.itemName}
              </Link>
              <Badge tone={STATUS_TONE[item.plan.status]}>
                {PLAN_STATUS_LABELS[item.plan.status]}
              </Badge>
              {item.hasConflict ? <Badge tone="danger">规则冲突</Badge> : null}
            </div>
            <PlanSummary plan={item.plan} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MaintenanceCalendar({ data }: { data: CalendarDto }) {
  const cells = monthCells(data.month);
  const datedDays = Object.keys(data.days).sort();
  const [year, month] = data.month.split("-");

  return (
    <div className="mx-auto w-full max-w-5xl">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            养护日历
          </h1>
          <p className="text-muted-foreground mt-2">
            {data.vehicleCount} 辆在用车辆的保养到期日；今天 {data.today}。
            只显示有依据算出的日期。
          </p>
        </div>
        <nav aria-label="切换月份" className="flex items-center gap-2">
          <Link
            aria-label="上个月"
            className={buttonVariants({ size: "icon", variant: "outline" })}
            href={`/dashboard/calendar?month=${shiftMonth(data.month, -1)}`}
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
          </Link>
          <span className="text-foreground min-w-28 text-center font-semibold tabular-nums">
            {year} 年 {Number(month)} 月
          </span>
          <Link
            aria-label="下个月"
            className={buttonVariants({ size: "icon", variant: "outline" })}
            href={`/dashboard/calendar?month=${shiftMonth(data.month, 1)}`}
          >
            <ChevronRight aria-hidden="true" className="size-4" />
          </Link>
          {/* M12: plain download (session cookie); no subscription link. */}
          <a
            className={buttonVariants({ size: "sm", variant: "outline" })}
            download
            href="/api/calendar/ics"
          >
            导出 ICS
          </a>
        </nav>
      </header>

      <ItemList
        description="到期日在本月之前且仍未完成。"
        items={data.overdue}
        title="之前已到期"
      />

      <section aria-label="月历" className="mt-6 hidden sm:block">
        <div className="border-border bg-surface grid grid-cols-7 overflow-hidden rounded-xl border">
          {WEEKDAYS.map((day) => (
            <div
              className="text-muted-foreground border-border border-b p-2 text-center text-xs font-medium"
              key={day}
            >
              {day}
            </div>
          ))}
          {cells.map((date, index) => (
            <div
              className={cn(
                "border-border min-h-24 border-b p-1.5",
                index % 7 !== 6 && "border-r",
                date === data.today && "bg-primary-soft/40",
              )}
              key={date ?? `pad-${index}`}
            >
              {date ? (
                <>
                  <p
                    className={cn(
                      "text-muted-foreground text-xs tabular-nums",
                      date === data.today && "text-primary font-semibold",
                    )}
                  >
                    {Number(date.slice(8))}
                  </p>
                  <div className="mt-1 space-y-1">
                    {(data.days[date] ?? []).map((item) => (
                      <ItemChip
                        item={item}
                        key={`${item.vehicleId}-${item.ruleId}`}
                      />
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      <section aria-label="本月到期" className="mt-6 sm:hidden">
        {datedDays.length === 0 ? (
          <p className="text-muted-foreground text-sm">本月没有到期项目。</p>
        ) : (
          <ul className="space-y-3">
            {datedDays.map((date) => (
              <li key={date}>
                <p className="text-foreground text-sm font-semibold">{date}</p>
                <div className="mt-1 space-y-1">
                  {(data.days[date] ?? []).map((item) => (
                    <ItemChip
                      item={item}
                      key={`${item.vehicleId}-${item.ruleId}`}
                    />
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ItemList
        description="没有日期周期，只按里程计算。"
        items={data.mileageOnly}
        title="按里程到期"
      />
      <ItemList
        description="缺少上次记录、日期未知或里程待确认，暂时算不出到期；请到保养计划页补录。"
        items={data.unknown}
        title="待确认"
      />
      <ItemList
        description="按状态检查的项目不生成日期。"
        items={data.condition}
        title="按状态检查"
      />
    </div>
  );
}
