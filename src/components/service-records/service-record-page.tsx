"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ClipboardList, Wrench } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { CreateServiceRecordDialog } from "@/components/service-records/create-service-record-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { VehicleStatusBadge } from "@/components/vehicles/vehicle-status-badge";
import {
  formatServiceCost,
  formatServiceDateTime,
  formatServiceOdometer,
} from "@/lib/service-record-format";
import { getServiceRecordTypeLabel } from "@/lib/service-record-labels";
import type {
  ServiceRecordType,
  ServiceSummaryDto,
  VehicleServicePageDto,
} from "@/lib/service-record-types";
import { cn } from "@/lib/utils";

function SummaryCard({
  label,
  summary,
}: {
  label: string;
  summary: ServiceSummaryDto;
}) {
  return (
    <section className="border-border bg-surface rounded-xl border p-5 shadow-sm">
      <h2 className="text-foreground font-semibold">{label}</h2>
      <dl className="mt-4 grid grid-cols-2 gap-4">
        <div>
          <dt className="text-muted-foreground text-sm">次数</dt>
          <dd className="text-foreground mt-1 text-lg font-semibold">
            {summary.count}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-sm">总费用</dt>
          <dd className="text-foreground mt-1 font-medium">
            {formatServiceCost(summary.totalCost)}
          </dd>
        </div>
      </dl>
    </section>
  );
}

export function ServiceRecordPage({
  data,
  initialCreateType = null,
  workOrders = null,
}: {
  data: VehicleServicePageDto;
  initialCreateType?: ServiceRecordType | null;
  /** M8: work order drafts and the entry to a new work order. */
  workOrders?: React.ReactNode;
}) {
  const [createType, setCreateType] = useState<ServiceRecordType | null>(
    initialCreateType,
  );
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    // Opened from quick add: drop ?new= so a reload does not reopen the dialog.
    if (initialCreateType) {
      router.replace(pathname, { scroll: false });
    }
  }, [initialCreateType, pathname, router]);
  const { vehicle } = data;
  const canAdd = vehicle.status === "ACTIVE";

  return (
    <div className="mx-auto w-full max-w-6xl">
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
            <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
              {vehicle.name} · 维修与保养
            </h1>
            <VehicleStatusBadge status={vehicle.status} />
          </div>
          <p className="text-muted-foreground mt-2">
            {vehicle.brand} {vehicle.model}
          </p>
        </div>
        {canAdd ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button onClick={() => setCreateType("MAINTENANCE")}>
              <ClipboardList aria-hidden="true" className="size-4" />
              新增保养记录
            </Button>
            <Button onClick={() => setCreateType("REPAIR")}>
              <Wrench aria-hidden="true" className="size-4" />
              新增维修记录
            </Button>
          </div>
        ) : null}
      </header>

      {!canAdd ? (
        <div className="border-border bg-surface-soft text-muted-foreground mt-6 rounded-xl border px-4 py-3 text-sm">
          该车辆已归档，只能查看历史维修与保养记录。
        </div>
      ) : null}

      {workOrders}

      <div className="mt-8 grid gap-4 md:grid-cols-3">
        <SummaryCard label="保养汇总" summary={data.maintenanceSummary} />
        <SummaryCard label="维修汇总" summary={data.repairSummary} />
        <SummaryCard label="整体汇总" summary={data.overallSummary} />
      </div>

      <section aria-labelledby="service-record-list" className="mt-8">
        <h2
          className="text-foreground text-lg font-semibold"
          id="service-record-list"
        >
          记录
        </h2>
        {data.records.length === 0 ? (
          <div className="border-border bg-surface mt-4 rounded-xl border px-6 py-12 text-center shadow-sm">
            <Wrench
              aria-hidden="true"
              className="text-primary mx-auto size-9"
            />
            <h3 className="text-foreground mt-4 font-semibold">
              暂无维修与保养记录
            </h3>
            <p className="text-muted-foreground mt-2 text-sm">
              {canAdd
                ? "可使用上方按钮录入第一条记录。"
                : "该归档车辆目前没有维修与保养记录。"}
            </p>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.records.map((record) => {
              const version = record.currentVersion;
              return (
                <article
                  className="border-border bg-surface min-w-0 rounded-xl border p-5 shadow-sm"
                  key={record.id}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="bg-primary-soft text-primary rounded-full px-2.5 py-1 text-xs font-medium">
                      {getServiceRecordTypeLabel(version.type)}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      Version {version.versionNumber}
                      {version.versionNumber > 1 ? " · 已更正" : ""}
                    </span>
                  </div>
                  <h3 className="text-foreground mt-4 text-lg font-semibold break-words">
                    {version.title}
                  </h3>
                  <p className="text-primary mt-2 text-2xl font-semibold tracking-tight">
                    {formatServiceCost(version.totalCost)}
                  </p>
                  <p
                    className={cn(
                      "mt-4 text-sm break-words",
                      version.providerName
                        ? "text-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    {version.providerName ?? "未填写服务商"}
                  </p>
                  <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <dt className="text-muted-foreground">时间</dt>
                      <dd className="text-foreground mt-1">
                        {formatServiceDateTime(version.occurredAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">里程</dt>
                      <dd className="text-foreground mt-1">
                        {formatServiceOdometer(version.odometerKm)}
                      </dd>
                    </div>
                  </dl>
                  <Link
                    className={cn(
                      buttonVariants({ variant: "outline" }),
                      "mt-5 w-full",
                    )}
                    href={`/dashboard/vehicles/${vehicle.id}/service/${record.id}`}
                  >
                    查看详情
                  </Link>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {createType ? (
        <CreateServiceRecordDialog
          onOpenChange={(open) => {
            if (!open) setCreateType(null);
          }}
          open
          type={createType}
          vehicleId={vehicle.id}
        />
      ) : null}
    </div>
  );
}
