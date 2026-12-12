"use client";

import { useState } from "react";
import { ArrowLeft, FileUp, Gauge, History, Plus, Wrench } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/forms/form-controls";
import { TrustBadge } from "@/components/knowledge/knowledge-shared";
import { Button } from "@/components/ui/button";
import { formatBusinessDateTime } from "@/lib/business-time";
import type { TrustLevelName } from "@/lib/knowledge-types";
import {
  MAINTENANCE_ACTION_LABELS,
  MAINTENANCE_DATE_PRECISION_LABELS,
  MAINTENANCE_EVENT_KIND_LABELS,
  MAINTENANCE_RULE_CATEGORY_LABELS,
  MAINTENANCE_RULE_KIND_LABELS,
  MILEAGE_UNAVAILABLE_LABELS,
  PLAN_STATUS_LABELS,
  PLAN_STATUS_TONE as STATUS_TONE,
  type MaintenanceEventDto,
  type MaintenancePageDto,
  type MaintenancePlanDto,
  type MaintenanceRuleDto,
  type MaintenanceRuleVersionDto,
} from "@/lib/maintenance-types";

import {
  CbsDialog,
  CorrectEventDialog,
  EventDialog,
  ImportDialog,
  RuleDialog,
} from "./maintenance-dialogs";

type DialogState =
  | {
      type: "rule";
      rule: MaintenanceRuleDto | null;
      draft: MaintenancePageDto["confirmedDrafts"][number] | null;
    }
  | { type: "event"; rule: MaintenanceRuleDto }
  | { type: "correct"; rule: MaintenanceRuleDto; event: MaintenanceEventDto }
  | { type: "cbs"; rule: MaintenanceRuleDto }
  | { type: "import" }
  | null;

function formatKm(value: string | number): string {
  return `${Number(value).toLocaleString("zh-CN", { maximumFractionDigits: 1 })} 公里`;
}

function describeIntervals(rule: MaintenanceRuleVersionDto): string {
  const part = (km: number | null, months: number | null) =>
    [
      km !== null ? formatKm(km) : null,
      months !== null ? `${months} 个月` : null,
    ]
      .filter(Boolean)
      .join(" 或 ");
  const regular = part(rule.intervalKm, rule.intervalMonths);
  const first = part(rule.firstIntervalKm, rule.firstIntervalMonths);
  const texts = [
    first ? `首次 ${first}` : null,
    regular ? `之后每 ${regular}` : null,
  ].filter(Boolean);
  return texts.length > 0
    ? texts.join("，")
    : MAINTENANCE_RULE_KIND_LABELS[rule.kind];
}

function describeReminders(rule: MaintenanceRuleVersionDto): string {
  const days = rule.reminderDays
    ? rule.reminderDays
        .split(",")
        .map((day) => (day === "0" ? "当天" : `${day} 天`))
        .join(" / ")
    : null;
  const km = rule.reminderKm
    ? rule.reminderKm
        .split(",")
        .map((value) => (value === "0" ? "到达里程" : `剩 ${formatKm(value)}`))
        .join(" / ")
    : null;
  return (
    [days ? `提前 ${days}` : null, km].filter(Boolean).join("；") || "不提醒"
  );
}

function describeDate(value: string | null, precision: string): string {
  if (value === null) return "日期未知";
  if (precision === "MONTH") return value.slice(0, 7);
  if (precision === "YEAR") return `${value.slice(0, 4)} 年`;
  return value;
}

export function PlanSummary({ plan }: { plan: MaintenancePlanDto }) {
  const lines: string[] = [];

  if (plan.status === "NEEDS_BASELINE") {
    lines.push(
      plan.basis === "CBS"
        ? "还没有 CBS 读数，请录入车辆显示的到期信息"
        : "缺少上次记录：请补录上次保养或起算点（例如新车交付）",
    );
  } else if (plan.status === "CONDITION") {
    lines.push("按状态检查，不生成到期日期");
  } else if (plan.status === "AWAITING_CBS") {
    lines.push("已记录完成，等待车辆更新 CBS 后再录入读数");
  } else if (plan.status !== "INACTIVE") {
    if (plan.dueDate) {
      const days =
        plan.daysRemaining === null
          ? ""
          : plan.daysRemaining > 0
            ? `，还有 ${plan.daysRemaining} 天`
            : plan.daysRemaining === 0
              ? "，就是今天"
              : `，已过 ${-plan.daysRemaining} 天`;
      lines.push(
        `下次日期 ${plan.dueDate}${plan.dueDateEstimated ? "（按不精确的日期估算，偏早）" : ""}${days}`,
      );
    } else if (plan.dateUnavailable) {
      lines.push("上次日期未知，日期方向无法计算");
    }

    if (plan.dueKm || plan.kmUnavailable) {
      const remaining =
        plan.kmRemaining === null
          ? ""
          : Number(plan.kmRemaining) > 0
            ? `，还有 ${formatKm(plan.kmRemaining)}`
            : `，已超 ${formatKm(-Number(plan.kmRemaining))}`;
      lines.push(
        `${plan.dueKm ? `下次里程 ${formatKm(plan.dueKm)}${remaining}` : "里程方向无法计算"}${
          plan.kmUnavailable
            ? `（${MILEAGE_UNAVAILABLE_LABELS[plan.kmUnavailable]}）`
            : ""
        }`,
      );
    }

    if (plan.firstTrigger && plan.dueDate && plan.kmStatus) {
      lines.push(`先到的是：${plan.firstTrigger === "DATE" ? "时间" : "里程"}`);
    }
  }

  return (
    <ul className="text-muted-foreground mt-2 space-y-0.5 text-sm">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

function RuleCard({
  rule,
  data,
  onDialog,
}: {
  rule: MaintenanceRuleDto;
  data: MaintenancePageDto;
  onDialog: (state: DialogState) => void;
}) {
  const [showHistory, setShowHistory] = useState(false);
  const current = rule.current;
  const baseline = rule.plan.baseline;
  const canRecord = data.canRecord && current.isActive;

  return (
    <li className="border-border bg-surface rounded-xl border p-4 shadow-sm sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-foreground font-semibold">
              {current.itemName}
            </h3>
            <Badge tone={STATUS_TONE[rule.plan.status]}>
              {PLAN_STATUS_LABELS[rule.plan.status]}
            </Badge>
            {rule.hasConflict ? <Badge tone="danger">规则冲突</Badge> : null}
          </div>
          <p className="text-muted-foreground mt-1 text-xs">
            {MAINTENANCE_ACTION_LABELS[current.action]} ·{" "}
            {describeIntervals(current)} ·{" "}
            {MAINTENANCE_RULE_CATEGORY_LABELS[current.category]} · 第{" "}
            {current.versionNumber} 版
          </p>
          {rule.source ? (
            <p className="text-muted-foreground mt-1 flex flex-wrap items-center gap-1.5 text-xs">
              来源：{rule.source.documentTitle}
              {rule.source.pageNumber !== null
                ? ` 第 ${rule.source.pageNumber} 页`
                : ""}
              <TrustBadge level={rule.source.trustLevel as TrustLevelName} />
            </p>
          ) : null}
          {current.condition ? (
            <p className="text-muted-foreground mt-1 text-xs">
              条件：{current.condition}
            </p>
          ) : null}
          {current.kind !== "CONDITION" ? (
            <p className="text-muted-foreground mt-1 text-xs">
              提醒：{describeReminders(current)}
            </p>
          ) : null}
          {baseline ? (
            <p className="text-foreground mt-2 text-sm">
              上次：{MAINTENANCE_EVENT_KIND_LABELS[baseline.kind]}{" "}
              {describeDate(baseline.performedOn, baseline.datePrecision)}
              {baseline.odometerKm ? ` · ${formatKm(baseline.odometerKm)}` : ""}
            </p>
          ) : null}
          <PlanSummary plan={rule.plan} />
          {rule.hasConflict ? (
            <p className="text-danger mt-1 text-xs">
              同一项目有多条启用中的规则，可能得出不同的到期结论，请停用其中一条。
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {canRecord ? (
            <Button onClick={() => onDialog({ type: "event", rule })} size="sm">
              <Wrench aria-hidden="true" className="size-4" />
              记录
            </Button>
          ) : null}
          {canRecord && current.kind === "CBS" ? (
            <Button
              onClick={() => onDialog({ type: "cbs", rule })}
              size="sm"
              variant="outline"
            >
              <Gauge aria-hidden="true" className="size-4" />
              录入 CBS
            </Button>
          ) : null}
          {data.canManage ? (
            <Button
              onClick={() => onDialog({ type: "rule", rule, draft: null })}
              size="sm"
              variant="outline"
            >
              修改规则
            </Button>
          ) : null}
          <Button
            onClick={() => setShowHistory((value) => !value)}
            size="sm"
            variant="ghost"
          >
            <History aria-hidden="true" className="size-4" />
            {showHistory ? "收起" : "历史"}
          </Button>
        </div>
      </div>
      {showHistory ? (
        <div className="border-border mt-4 grid gap-4 border-t pt-4 md:grid-cols-2">
          <div>
            <h4 className="text-foreground text-sm font-medium">保养记录</h4>
            {rule.events.length === 0 ? (
              <p className="text-muted-foreground mt-1 text-sm">还没有记录。</p>
            ) : (
              <ul className="mt-1 space-y-2">
                {rule.events.map((event) => (
                  <li className="text-sm" key={event.id}>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={
                          event.current.isVoided
                            ? "text-muted-foreground line-through"
                            : "text-foreground"
                        }
                      >
                        {MAINTENANCE_EVENT_KIND_LABELS[event.current.kind]}{" "}
                        {describeDate(
                          event.current.performedOn,
                          event.current.datePrecision,
                        )}
                        {event.current.odometerKm
                          ? ` · ${formatKm(event.current.odometerKm)}`
                          : ""}
                      </span>
                      {event.current.datePrecision !== "DAY" &&
                      event.current.datePrecision !== "UNKNOWN" ? (
                        <Badge>
                          {
                            MAINTENANCE_DATE_PRECISION_LABELS[
                              event.current.datePrecision
                            ]
                          }
                        </Badge>
                      ) : null}
                      {event.current.isVoided ? (
                        <Badge tone="danger">已作废</Badge>
                      ) : null}
                      {event.history.length > 1 ? (
                        <Badge>已更正 {event.history.length - 1} 次</Badge>
                      ) : null}
                      {data.canManage ? (
                        <Button
                          className="h-7 px-2"
                          onClick={() =>
                            onDialog({ type: "correct", rule, event })
                          }
                          size="sm"
                          variant="ghost"
                        >
                          更正
                        </Button>
                      ) : null}
                    </div>
                    <p className="text-muted-foreground text-xs">
                      {event.current.createdByName} ·{" "}
                      {formatBusinessDateTime(event.current.createdAt)}
                      {event.serviceRecord
                        ? ` · 维修记录：${event.serviceRecord.title}`
                        : ""}
                      {event.current.notes ? ` · ${event.current.notes}` : ""}
                      {event.current.correctionReason
                        ? ` · 更正原因：${event.current.correctionReason}`
                        : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {rule.cbsReadings.length > 0 ? (
              <>
                <h4 className="text-foreground mt-4 text-sm font-medium">
                  CBS 读数
                </h4>
                <ul className="mt-1 space-y-1 text-sm">
                  {rule.cbsReadings.map((reading) => (
                    <li className="text-muted-foreground" key={reading.id}>
                      {reading.observedOn}：
                      {reading.dueOn ? `到期 ${reading.dueOn}` : ""}
                      {reading.remainingKm !== null
                        ? ` 剩余 ${formatKm(reading.remainingKm)}`
                        : ""}
                      {reading.odometerKm
                        ? `（当时 ${formatKm(reading.odometerKm)}）`
                        : ""}{" "}
                      · {reading.createdByName}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
          <div>
            <h4 className="text-foreground text-sm font-medium">规则版本</h4>
            <ul className="mt-1 space-y-2">
              {rule.history.map((version) => (
                <li className="text-sm" key={version.id}>
                  <p className="text-foreground">
                    第 {version.versionNumber} 版 · {describeIntervals(version)}
                    {version.isActive ? "" : " · 已停用"}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {version.createdByName} ·{" "}
                    {formatBusinessDateTime(version.createdAt)}
                    {version.changeReason ? ` · ${version.changeReason}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </li>
  );
}

export function VehicleMaintenancePage({ data }: { data: MaintenancePageDto }) {
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dialogKey, setDialogKey] = useState(0);
  const vehicleId = data.vehicle.id;
  const open = (state: DialogState) => {
    setDialogKey((key) => key + 1);
    setDialog(state);
  };
  const close = (isOpen: boolean) => {
    if (!isOpen) setDialog(null);
  };
  const active = data.rules.filter((rule) => rule.current.isActive);
  const inactive = data.rules.filter((rule) => !rule.current.isActive);

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Link
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm"
        href={`/dashboard/vehicles/${encodeURIComponent(vehicleId)}`}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        返回车辆
      </Link>
      <header className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            保养计划
          </h1>
          <p className="text-muted-foreground mt-2">
            {data.vehicle.name} · 今天 {data.today} · 当前里程{" "}
            {data.currentOdometer ? formatKm(data.currentOdometer.km) : "未知"}
            {data.odometerConflict ? "（有冲突，待确认）" : ""}
          </p>
          {data.vehicle.status !== "ACTIVE" ? (
            <p className="text-muted-foreground mt-1 text-sm">
              车辆已归档，保养记录只读。
            </p>
          ) : null}
        </div>
        {data.canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => open({ type: "import" })} variant="outline">
              <FileUp aria-hidden="true" className="size-4" />
              CSV 补录
            </Button>
            <Button
              onClick={() => open({ type: "rule", rule: null, draft: null })}
            >
              <Plus aria-hidden="true" className="size-4" />
              新建规则
            </Button>
          </div>
        ) : null}
      </header>

      {data.canManage && data.confirmedDrafts.length > 0 ? (
        <section className="border-border bg-surface mt-6 rounded-xl border p-4 sm:p-5">
          <h2 className="text-foreground font-semibold">
            资料库里已确认、还没建规则的草稿
          </h2>
          <ul className="mt-2 space-y-2">
            {data.confirmedDrafts.map((draft) => (
              <li
                className="flex flex-wrap items-center justify-between gap-2 text-sm"
                key={draft.id}
              >
                <span className="text-foreground">{draft.itemName}</span>
                <Button
                  onClick={() => open({ type: "rule", rule: null, draft })}
                  size="sm"
                  variant="outline"
                >
                  建为规则
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data.rules.length === 0 ? (
        <p className="text-muted-foreground mt-8 text-sm">
          还没有保养规则。
          {data.canManage
            ? "可以新建规则，或从资料库已确认的草稿创建。"
            : "请联系超级管理员添加。"}
        </p>
      ) : (
        <ul className="mt-6 space-y-3">
          {active.map((rule) => (
            <RuleCard data={data} key={rule.id} onDialog={open} rule={rule} />
          ))}
        </ul>
      )}

      {inactive.length > 0 ? (
        <>
          <h2 className="text-muted-foreground mt-8 text-sm font-medium">
            已停用的规则
          </h2>
          <ul className="mt-2 space-y-3 opacity-80">
            {inactive.map((rule) => (
              <RuleCard data={data} key={rule.id} onDialog={open} rule={rule} />
            ))}
          </ul>
        </>
      ) : null}

      {dialog?.type === "rule" ? (
        <RuleDialog
          draft={dialog.draft}
          key={dialogKey}
          onOpenChange={close}
          open
          rule={dialog.rule}
          vehicleId={vehicleId}
        />
      ) : null}
      {dialog?.type === "event" ? (
        <EventDialog
          key={dialogKey}
          onOpenChange={close}
          open
          rule={dialog.rule}
          serviceRecords={data.serviceRecords}
          today={data.today}
          vehicleId={vehicleId}
        />
      ) : null}
      {dialog?.type === "correct" ? (
        <CorrectEventDialog
          event={dialog.event}
          key={dialogKey}
          onOpenChange={close}
          open
          rule={dialog.rule}
        />
      ) : null}
      {dialog?.type === "cbs" ? (
        <CbsDialog
          currentKm={data.currentOdometer?.km ?? null}
          key={dialogKey}
          onOpenChange={close}
          open
          rule={dialog.rule}
          today={data.today}
          vehicleId={vehicleId}
        />
      ) : null}
      {dialog?.type === "import" ? (
        <ImportDialog
          key={dialogKey}
          onOpenChange={close}
          open
          vehicleId={vehicleId}
        />
      ) : null}
    </div>
  );
}
