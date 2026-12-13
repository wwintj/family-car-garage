"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Gauge, Plus, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  ObservationDialog,
  VoidObservationDialog,
} from "@/components/vehicle-observations/observation-dialog";
import { ObservationIntakeTools } from "@/components/vehicle-observations/observation-intake-tools";
import { VehicleStatusBadge } from "@/components/vehicles/vehicle-status-badge";
import {
  formatDecimal,
  formatEnergyDateTime,
} from "@/lib/energy-record-format";
import {
  canRecordFuelLevel,
  canRecordSoc,
  type VehicleLatestValueDto,
  type VehicleObservationPageDto,
  type VehicleStatusEntryDto,
} from "@/lib/vehicle-observation-types";
import type { ObservationPrefill } from "@/lib/quick-add";
import { cn } from "@/lib/utils";

function SummaryCard({
  label,
  value,
  latest,
  warning,
}: {
  label: string;
  value: string | null;
  latest: VehicleLatestValueDto<unknown>;
  warning?: string | null;
}) {
  return (
    <div className="border-border bg-surface min-w-0 rounded-xl border p-5 shadow-sm">
      <p className="text-muted-foreground text-sm">{label}</p>
      <p
        className={cn(
          "mt-2 text-2xl font-semibold tracking-tight",
          value ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {value ?? "暂无记录"}
      </p>
      {latest ? (
        <p className="text-muted-foreground mt-2 text-xs">
          {formatEnergyDateTime(latest.observedAt)} · {latest.sourceLabel}
        </p>
      ) : null}
      {warning ? (
        <p className="text-danger mt-2 flex items-center gap-1.5 text-xs font-medium">
          <TriangleAlert aria-hidden="true" className="size-3.5" />
          {warning}
        </p>
      ) : null}
    </div>
  );
}

function StatusTag({ entry }: { entry: VehicleStatusEntryDto }) {
  if (entry.odometerStatus === "CONFLICT") {
    return (
      <span className="bg-danger-soft text-danger rounded-full px-2.5 py-1 text-xs font-medium">
        里程冲突，待确认
      </span>
    );
  }

  if (entry.odometerStatus === "CONFIRMED_ROLLBACK") {
    return (
      <span className="bg-surface-soft text-muted-foreground rounded-full px-2.5 py-1 text-xs font-medium">
        已确认倒退
      </span>
    );
  }

  return null;
}

function EntryRow({
  entry,
  canCorrect,
  onCorrect,
  onVoid,
  voided,
}: {
  entry: VehicleStatusEntryDto;
  canCorrect: boolean;
  onCorrect?: () => void;
  onVoid?: () => void;
  voided?: boolean;
}) {
  const readings = [
    entry.odometerKm ? `${formatDecimal(entry.odometerKm)} km` : null,
    entry.socPercent !== null ? `电量 ${entry.socPercent}%` : null,
    entry.fuelLevelPercent !== null ? `油量 ${entry.fuelLevelPercent}%` : null,
    entry.rangeKm !== null ? `续航 ${entry.rangeKm} km` : null,
  ].filter(Boolean);
  const versionCount = entry.history.length;

  return (
    <li
      className={cn(
        "border-border bg-surface rounded-xl border p-4 shadow-sm sm:p-5",
        voided && "opacity-70",
      )}
    >
      {entry.startsSegment || (entry.isOdometerReset && !voided) ? (
        <p className="text-primary mb-2 text-xs font-medium">
          仪表更换或归零，从这里重新计算里程
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <span className="bg-primary-soft text-primary rounded-full px-2.5 py-1 text-xs font-medium">
          {entry.sourceLabel}
        </span>
        <StatusTag entry={entry} />
        {versionCount > 1 ? (
          <span className="text-muted-foreground text-xs">
            Version {entry.history[0]?.versionNumber} · 已更正
          </span>
        ) : null}
        <span className="text-muted-foreground ml-auto text-xs">
          {formatEnergyDateTime(entry.observedAt)}
        </span>
      </div>
      <p className="text-foreground mt-3 text-lg font-semibold tracking-tight">
        {readings.join(" · ") || "无读数"}
      </p>
      {entry.notes ? (
        <p className="text-muted-foreground mt-1 text-sm break-words">
          {entry.notes}
        </p>
      ) : null}
      {voided && entry.history[0]?.correctionReason ? (
        <p className="text-muted-foreground mt-1 text-sm">
          作废原因：{entry.history[0].correctionReason}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground text-xs">
          {entry.createdByName}
        </span>
        {entry.href ? (
          <Link
            className={cn(
              buttonVariants({ variant: "ghost", size: "sm" }),
              "ml-auto",
            )}
            href={entry.href}
          >
            查看原记录
          </Link>
        ) : null}
        {canCorrect && entry.source === "MANUAL" ? (
          <div className="ml-auto flex gap-2">
            <Button onClick={onCorrect} size="sm" variant="outline">
              {voided ? "更正并恢复" : "更正"}
            </Button>
            {!voided ? (
              <Button onClick={onVoid} size="sm" variant="ghost">
                作废
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {versionCount > 1 ? (
        <details className="mt-3 text-sm">
          <summary className="text-muted-foreground cursor-pointer">
            版本历史（{versionCount}）
          </summary>
          <ol className="mt-2 space-y-2">
            {entry.history.map((version) => (
              <li className="text-muted-foreground" key={version.versionNumber}>
                Version {version.versionNumber} ·{" "}
                {formatEnergyDateTime(version.createdAt)} ·{" "}
                {version.createdByName}
                {version.isVoided ? " · 作废" : ""}
                {version.odometerKm
                  ? ` · ${formatDecimal(version.odometerKm)} km`
                  : ""}
                {version.correctionReason
                  ? ` · 原因：${version.correctionReason}`
                  : ""}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </li>
  );
}

export function VehicleObservationPage({
  data,
  canCorrect,
  initialCreate = false,
  prefill,
}: {
  data: VehicleObservationPageDto;
  canCorrect: boolean;
  initialCreate?: boolean;
  prefill?: ObservationPrefill;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { vehicle } = data;
  const canAdd = vehicle.status === "ACTIVE";
  const [isCreateOpen, setIsCreateOpen] = useState(initialCreate && canAdd);
  const [correcting, setCorrecting] = useState<VehicleStatusEntryDto | null>(
    null,
  );
  const [voiding, setVoiding] = useState<VehicleStatusEntryDto | null>(null);

  useEffect(() => {
    if (initialCreate) {
      router.replace(pathname, { scroll: false });
    }
  }, [initialCreate, pathname, router]);

  const odometer = data.current.odometer;

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Link
        className={cn(buttonVariants({ variant: "ghost" }), "-ml-3")}
        href={`/dashboard/vehicles/${vehicle.id}`}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        返回车辆详情
      </Link>

      <header className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-foreground min-w-0 text-2xl font-semibold tracking-tight break-words sm:text-3xl">
              {vehicle.name} · 里程与状态
            </h1>
            <VehicleStatusBadge status={vehicle.status} />
          </div>
          <p className="text-muted-foreground mt-2 break-words">
            汇总手动读数和加油、充电、维修保养记录里的里程，不需要重复录入。
          </p>
        </div>
        {canAdd ? (
          <Button onClick={() => setIsCreateOpen(true)}>
            <Plus aria-hidden="true" className="size-4" />
            记录读数
          </Button>
        ) : null}
      </header>

      {!canAdd ? (
        <div className="border-border bg-surface-soft text-muted-foreground mt-6 rounded-xl border px-4 py-3 text-sm">
          该车辆已归档，只能查看历史读数。
        </div>
      ) : null}

      {data.conflictCount > 0 ? (
        <div
          className="border-danger/30 bg-danger-soft text-danger mt-6 flex items-start gap-2 rounded-xl border px-4 py-3 text-sm"
          role="status"
        >
          <TriangleAlert
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0"
          />
          <span>
            有 {data.conflictCount}{" "}
            条读数出现里程倒退，无法判断哪条有误。请核对后由管理员更正或作废，或补记仪表更换。
          </span>
        </div>
      ) : null}

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard
          label="当前里程"
          latest={odometer}
          value={odometer ? `${formatDecimal(odometer.value)} km` : null}
          warning={odometer?.needsReview ? "最新读数存在冲突，待确认" : null}
        />
        {canRecordSoc(vehicle.powertrain) ? (
          <SummaryCard
            label="最近电量"
            latest={data.current.soc}
            value={data.current.soc ? `${data.current.soc.value}%` : null}
          />
        ) : null}
        {canRecordFuelLevel(vehicle.powertrain) ? (
          <SummaryCard
            label="最近油量"
            latest={data.current.fuelLevel}
            value={
              data.current.fuelLevel ? `${data.current.fuelLevel.value}%` : null
            }
          />
        ) : null}
        <SummaryCard
          label="最近仪表续航"
          latest={data.current.range}
          value={data.current.range ? `${data.current.range.value} km` : null}
        />
      </div>

      <section aria-labelledby="observation-timeline" className="mt-8">
        <h2
          className="text-foreground text-lg font-semibold"
          id="observation-timeline"
        >
          时间线
        </h2>
        <p className="text-muted-foreground mt-1 text-sm">
          按读数发生的时间排列。当前里程取时间上最新的一条，不取最大值。
        </p>
        {data.entries.length === 0 ? (
          <div className="border-border bg-surface mt-4 rounded-xl border px-6 py-12 text-center shadow-sm">
            <Gauge aria-hidden="true" className="text-primary mx-auto size-9" />
            <h3 className="text-foreground mt-4 font-semibold">暂无读数</h3>
            <p className="text-muted-foreground mt-2 text-sm">
              {canAdd
                ? "可以记录一条仪表读数，加油、充电、维修记录里的里程也会自动出现在这里。"
                : "该归档车辆没有读数。"}
            </p>
          </div>
        ) : (
          <ol className="mt-4 space-y-3">
            {data.entries.map((entry) => (
              <EntryRow
                canCorrect={canCorrect}
                entry={entry}
                key={entry.id}
                onCorrect={() => setCorrecting(entry)}
                onVoid={() => setVoiding(entry)}
              />
            ))}
          </ol>
        )}
      </section>

      {canAdd ? (
        <ObservationIntakeTools
          powertrain={vehicle.powertrain}
          vehicleId={vehicle.id}
        />
      ) : null}

      {data.voided.length > 0 ? (
        <details className="mt-8">
          <summary className="text-muted-foreground cursor-pointer text-sm">
            已作废的读数（{data.voided.length}）
          </summary>
          <ol className="mt-3 space-y-3">
            {data.voided.map((entry) => (
              <EntryRow
                canCorrect={canCorrect}
                entry={entry}
                key={entry.id}
                onCorrect={() => setCorrecting(entry)}
                voided
              />
            ))}
          </ol>
        </details>
      ) : null}

      {isCreateOpen ? (
        <ObservationDialog
          initialValues={prefill}
          onOpenChange={setIsCreateOpen}
          open
          powertrain={vehicle.powertrain}
          vehicleId={vehicle.id}
        />
      ) : null}
      {correcting ? (
        <ObservationDialog
          entry={correcting}
          key={correcting.id}
          onOpenChange={(open) => {
            if (!open) setCorrecting(null);
          }}
          open
          powertrain={vehicle.powertrain}
          vehicleId={vehicle.id}
        />
      ) : null}
      {voiding ? (
        <VoidObservationDialog
          entry={voiding}
          onOpenChange={(open) => {
            if (!open) setVoiding(null);
          }}
          open
          vehicleId={vehicle.id}
        />
      ) : null}
    </div>
  );
}
