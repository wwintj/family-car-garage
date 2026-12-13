"use client";

import { useState } from "react";
import { Bell, CheckCheck, Play, Send } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Badge, sendJsonRequest } from "@/components/forms/form-controls";
import { Button, buttonVariants } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast-provider";
import { formatBusinessDateTime } from "@/lib/business-time";
import { REMINDER_STATUS_LABELS } from "@/lib/maintenance-reminders";
import type {
  JobRunDto,
  ReminderRecordDto,
  RemindersPageDto,
} from "@/lib/reminder-types";
import { cn } from "@/lib/utils";

const RUN_STATUS_LABELS: Record<JobRunDto["status"], string> = {
  RUNNING: "运行中",
  SUCCEEDED: "完成",
  PARTIAL: "部分失败",
  FAILED: "失败",
};

function describeReminder(reminder: ReminderRecordDto): string {
  if (reminder.direction === "DATE") {
    const when =
      reminder.offsetValue === 0
        ? "到期当天"
        : `提前 ${reminder.offsetValue} 天`;
    return `${when}（${reminder.scheduledOn ?? "?"}，到期 ${reminder.dueDate ?? "?"}）`;
  }
  const km = Number(reminder.dueKm ?? "0").toLocaleString("zh-CN");
  return reminder.offsetValue === 0
    ? `到达 ${km} 公里`
    : `剩 ${reminder.offsetValue.toLocaleString("zh-CN")} 公里（到期 ${km} 公里）`;
}

export function NotificationsPage({ data }: { data: RemindersPageDto }) {
  const router = useRouter();
  const toast = useToast();
  const [isPending, setIsPending] = useState(false);

  async function post(url: string, body: unknown, fallback: string) {
    setIsPending(true);
    const result = await sendJsonRequest<{ message?: string }>(
      url,
      "POST",
      body,
      fallback,
    );
    setIsPending(false);

    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    if (result.data.message) toast.success(result.data.message);
    router.refresh();
  }

  const upcoming = data.reminders.filter((item) => item.status === "PENDING");
  const sent = data.reminders.filter((item) => item.status === "SENT");

  return (
    <div className="mx-auto w-full max-w-4xl">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            通知与提醒
          </h1>
          <p className="text-muted-foreground mt-2">
            保养到期前按规则设置的档位在站内提醒；未读 {data.unreadCount} 条。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            className={buttonVariants({ variant: "outline" })}
            href="/dashboard/notifications/channels"
          >
            <Send aria-hidden="true" className="size-4" />
            通知渠道
          </Link>
          {data.canRunJob ? (
            <Button
              disabled={isPending}
              onClick={() =>
                void post(
                  "/api/admin/reminder-jobs",
                  {},
                  "提醒任务暂时无法运行，请稍后重试",
                )
              }
              variant="outline"
            >
              <Play aria-hidden="true" className="size-4" />
              立即检查提醒
            </Button>
          ) : null}
          <Button
            disabled={isPending || data.unreadCount === 0}
            onClick={() =>
              void post(
                "/api/notifications/read",
                {},
                "暂时无法标记已读，请稍后重试",
              )
            }
          >
            <CheckCheck aria-hidden="true" className="size-4" />
            全部标为已读
          </Button>
        </div>
      </header>

      <section aria-labelledby="notifications-heading" className="mt-6">
        <h2
          className="text-foreground font-semibold"
          id="notifications-heading"
        >
          站内通知
        </h2>
        {data.notifications.length === 0 ? (
          <p className="border-border bg-surface text-muted-foreground mt-3 rounded-xl border p-5 text-sm">
            <Bell aria-hidden="true" className="mr-1.5 inline size-4" />
            还没有通知。保养快到期时会出现在这里。
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {data.notifications.map((notification) => (
              <li
                className={cn(
                  "border-border bg-surface flex flex-col gap-2 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between",
                  notification.readAt === null && "border-primary/40",
                )}
                key={notification.id}
              >
                <div className="min-w-0">
                  <p className="text-foreground flex items-center gap-2 font-medium">
                    {notification.readAt === null ? (
                      <span
                        aria-label="未读"
                        className="bg-primary inline-block size-2 shrink-0 rounded-full"
                      />
                    ) : null}
                    <span className="min-w-0 break-words">
                      {notification.title}
                    </span>
                  </p>
                  <p className="text-muted-foreground mt-1 text-sm">
                    {notification.body} ·{" "}
                    {formatBusinessDateTime(notification.createdAt)}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Link
                    className={buttonVariants({
                      size: "sm",
                      variant: "outline",
                    })}
                    href={`/dashboard/vehicles/${encodeURIComponent(notification.vehicleId)}/maintenance`}
                  >
                    保养计划
                  </Link>
                  {notification.readAt === null ? (
                    <Button
                      disabled={isPending}
                      onClick={() =>
                        void post(
                          "/api/notifications/read",
                          { ids: [notification.id] },
                          "暂时无法标记已读，请稍后重试",
                        )
                      }
                      size="sm"
                      variant="ghost"
                    >
                      标为已读
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="upcoming-heading" className="mt-8">
        <h2 className="text-foreground font-semibold" id="upcoming-heading">
          待发送的提醒
        </h2>
        <p className="text-muted-foreground mt-1 text-sm">
          按当前保养计划生成；补录或更正记录后会重新计算，过时的提醒自动取消。
        </p>
        {upcoming.length === 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">暂无。</p>
        ) : (
          <ul className="border-border bg-surface mt-3 divide-y rounded-xl border">
            {upcoming.map((reminder) => (
              <li
                className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                key={reminder.id}
              >
                <span className="text-foreground min-w-0">
                  {reminder.vehicleName} · {reminder.itemName}
                </span>
                <span className="text-muted-foreground">
                  {describeReminder(reminder)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {sent.length > 0 ? (
        <section aria-labelledby="sent-heading" className="mt-8">
          <h2 className="text-foreground font-semibold" id="sent-heading">
            已发送的提醒
          </h2>
          <ul className="border-border bg-surface mt-3 divide-y rounded-xl border">
            {sent.map((reminder) => (
              <li
                className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                key={reminder.id}
              >
                <span className="text-foreground min-w-0">
                  {reminder.vehicleName} · {reminder.itemName}
                </span>
                <span className="text-muted-foreground flex items-center gap-2">
                  {describeReminder(reminder)}
                  <Badge tone="success">
                    {REMINDER_STATUS_LABELS[reminder.status]}
                  </Badge>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data.jobRuns ? (
        <section aria-labelledby="runs-heading" className="mt-8">
          <h2 className="text-foreground font-semibold" id="runs-heading">
            后台任务（仅超管可见）
          </h2>
          <p className="text-muted-foreground mt-1 text-sm">
            提醒由服务器上的定时命令 <code>pnpm reminders:run</code>{" "}
            生成和发送，不依赖网页打开。最近一次运行：
            {data.jobRuns[0]
              ? formatBusinessDateTime(data.jobRuns[0].startedAt)
              : "还没有运行过"}
          </p>
          {data.jobRuns.length > 0 ? (
            <ul className="border-border bg-surface mt-3 divide-y rounded-xl border">
              {data.jobRuns.map((run) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                  key={run.id}
                >
                  <span className="text-foreground">
                    {formatBusinessDateTime(run.startedAt)} ·{" "}
                    {run.trigger === "MANUAL"
                      ? `手动（${run.triggeredByName ?? "?"}）`
                      : "定时"}
                  </span>
                  <span className="text-muted-foreground flex items-center gap-2">
                    {run.vehicleCount} 辆车 · 发送 {run.sent} 条 · 通知{" "}
                    {run.notifications} 条
                    {run.failedVehicles > 0
                      ? ` · ${run.failedVehicles} 辆失败`
                      : ""}
                    <Badge
                      tone={
                        run.status === "SUCCEEDED"
                          ? "success"
                          : run.status === "RUNNING"
                            ? "neutral"
                            : "danger"
                      }
                    >
                      {RUN_STATUS_LABELS[run.status]}
                    </Badge>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
