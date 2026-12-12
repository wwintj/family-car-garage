import { CalendarClock } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/forms/form-controls";
import {
  PLAN_STATUS_LABELS,
  PLAN_STATUS_TONE as STATUS_TONE,
} from "@/lib/maintenance-types";
import type { PlanItemDto } from "@/lib/reminder-types";

function dueText(item: PlanItemDto): string {
  const { plan } = item;
  const parts: string[] = [];
  if (plan.dueDate && plan.daysRemaining !== null) {
    parts.push(
      plan.daysRemaining > 0
        ? `${plan.dueDate}（还有 ${plan.daysRemaining} 天）`
        : plan.daysRemaining === 0
          ? `${plan.dueDate}（今天）`
          : `${plan.dueDate}（已过 ${-plan.daysRemaining} 天）`,
    );
  }
  if (plan.dueKm && plan.kmRemaining !== null && plan.kmStatus !== null) {
    const remaining = Number(plan.kmRemaining);
    parts.push(
      remaining > 0
        ? `还剩 ${remaining.toLocaleString("zh-CN")} 公里`
        : `已超 ${(-remaining).toLocaleString("zh-CN")} 公里`,
    );
  }
  return parts.join(" · ");
}

/** Dashboard card: overdue and due-soon maintenance, most urgent first. */
export function MaintenanceTodo({
  todo,
}: {
  todo: { items: PlanItemDto[]; total: number };
}) {
  return (
    <section
      aria-labelledby="maintenance-todo-heading"
      className="border-border bg-surface mt-6 rounded-xl border p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          className="text-foreground flex items-center gap-2 font-semibold"
          id="maintenance-todo-heading"
        >
          <CalendarClock aria-hidden="true" className="text-primary size-5" />
          保养待办
        </h2>
        <Link
          className="text-primary text-sm font-medium hover:underline"
          href="/dashboard/calendar"
        >
          养护日历
        </Link>
      </div>
      {todo.items.length === 0 ? (
        <p className="text-muted-foreground mt-2 text-sm">
          近期没有到期或即将到期的保养。
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {todo.items.map((item) => (
            <li
              className="flex flex-wrap items-center justify-between gap-2 text-sm"
              key={`${item.vehicleId}-${item.ruleId}`}
            >
              <Link
                className="text-foreground min-w-0 font-medium hover:underline"
                href={`/dashboard/vehicles/${encodeURIComponent(item.vehicleId)}/maintenance`}
              >
                {item.vehicleName} · {item.itemName}
              </Link>
              <span className="text-muted-foreground flex items-center gap-2">
                {dueText(item)}
                <Badge tone={STATUS_TONE[item.plan.status]}>
                  {PLAN_STATUS_LABELS[item.plan.status]}
                </Badge>
              </span>
            </li>
          ))}
          {todo.total > todo.items.length ? (
            <li className="text-muted-foreground text-sm">
              还有 {todo.total - todo.items.length} 项，见养护日历。
            </li>
          ) : null}
        </ul>
      )}
    </section>
  );
}
