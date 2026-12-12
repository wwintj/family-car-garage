"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, BatteryCharging, CircleGauge, Fuel } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { EnergyEfficiencySection } from "@/components/energy-records/energy-efficiency-section";
import {
  CreateChargingRecordDialog,
  CreateFuelRecordDialog,
} from "@/components/energy-records/create-energy-record-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { VehicleStatusBadge } from "@/components/vehicles/vehicle-status-badge";
import {
  formatCny,
  formatDecimal,
  formatEnergyDateTime,
} from "@/lib/energy-record-format";
import { isEnergyTypeCompatibleWithPowertrain } from "@/lib/energy-record-policy";
import type {
  EnergyRecordType,
  EnergySummaryDto,
  VehicleEnergyPageDto,
} from "@/lib/energy-record-types";
import { cn } from "@/lib/utils";

function SummaryCard({
  type,
  summary,
}: {
  type: EnergyRecordType;
  summary: EnergySummaryDto;
}) {
  const isFuel = type === "FUEL";

  return (
    <section className="border-border bg-surface rounded-xl border p-5 shadow-sm">
      <div className="flex items-center gap-3">
        <span className="bg-primary-soft text-primary flex size-10 items-center justify-center rounded-lg">
          {isFuel ? (
            <Fuel aria-hidden="true" className="size-5" />
          ) : (
            <BatteryCharging aria-hidden="true" className="size-5" />
          )}
        </span>
        <h2 className="text-foreground font-semibold">
          {isFuel ? "加油汇总" : "充电汇总"}
        </h2>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-4 text-sm">
        <div>
          <dt className="text-muted-foreground">
            {isFuel ? "加油次数" : "充电次数"}
          </dt>
          <dd className="text-foreground mt-1 text-lg font-semibold">
            {summary.count}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            {isFuel ? "总升数" : "总电量"}
          </dt>
          <dd className="text-foreground mt-1 text-lg font-semibold">
            {formatDecimal(summary.quantity)} {isFuel ? "L" : "kWh"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">总费用</dt>
          <dd className="text-foreground mt-1 font-medium">
            {formatCny(summary.totalCost)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            {isFuel ? "平均每升价格" : "平均每度价格"}
          </dt>
          <dd className="text-foreground mt-1 font-medium">
            {summary.unitPrice ? formatCny(summary.unitPrice) : "暂无"}
          </dd>
        </div>
      </dl>
    </section>
  );
}

export function EnergyRecordPage({
  data,
  initialCreateType = null,
}: {
  data: VehicleEnergyPageDto;
  initialCreateType?: EnergyRecordType | null;
}) {
  const [createType, setCreateType] = useState<EnergyRecordType | null>(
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
  const supportsFuel = isEnergyTypeCompatibleWithPowertrain(
    vehicle.powertrain,
    "FUEL",
  );
  const supportsCharging = isEnergyTypeCompatibleWithPowertrain(
    vehicle.powertrain,
    "CHARGING",
  );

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
              {vehicle.name} · 能源记录
            </h1>
            <VehicleStatusBadge status={vehicle.status} />
          </div>
          <p className="text-muted-foreground mt-2">
            {vehicle.brand} {vehicle.model}
          </p>
        </div>
        {canAdd ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            {supportsFuel ? (
              <Button onClick={() => setCreateType("FUEL")}>
                <Fuel aria-hidden="true" className="size-4" />
                新增加油记录
              </Button>
            ) : null}
            {supportsCharging ? (
              <Button onClick={() => setCreateType("CHARGING")}>
                <BatteryCharging aria-hidden="true" className="size-4" />
                新增充电记录
              </Button>
            ) : null}
          </div>
        ) : null}
      </header>

      {!canAdd ? (
        <div className="border-border bg-surface-soft text-muted-foreground mt-6 rounded-xl border px-4 py-3 text-sm">
          该车辆已归档，只能查看历史能源记录。
        </div>
      ) : null}

      <div className="mt-8 grid gap-4 lg:grid-cols-2">
        {supportsFuel || data.fuelSummary.count > 0 ? (
          <SummaryCard summary={data.fuelSummary} type="FUEL" />
        ) : null}
        {supportsCharging || data.chargingSummary.count > 0 ? (
          <SummaryCard summary={data.chargingSummary} type="CHARGING" />
        ) : null}
      </div>

      {data.efficiency ? (
        <EnergyEfficiencySection efficiency={data.efficiency} />
      ) : null}

      <section aria-labelledby="energy-record-list" className="mt-8">
        <h2
          className="text-foreground text-lg font-semibold"
          id="energy-record-list"
        >
          记录
        </h2>
        {data.records.length === 0 ? (
          <div className="border-border bg-surface mt-4 rounded-xl border px-6 py-12 text-center shadow-sm">
            <CircleGauge
              aria-hidden="true"
              className="text-primary mx-auto size-9"
            />
            <h3 className="text-foreground mt-4 font-semibold">暂无能源记录</h3>
            <p className="text-muted-foreground mt-2 text-sm">
              {canAdd
                ? "可使用上方按钮录入第一条记录。"
                : "该归档车辆目前没有能源记录。"}
            </p>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.records.map((record) => {
              const version = record.currentVersion;
              const isFuel = record.type === "FUEL";
              return (
                <article
                  className="border-border bg-surface min-w-0 rounded-xl border p-5 shadow-sm"
                  key={record.id}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="bg-primary-soft text-primary rounded-full px-2.5 py-1 text-xs font-medium">
                      {isFuel ? "加油" : "充电"}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      Version {version.versionNumber}
                      {version.versionNumber > 1 ? " · 已更正" : ""}
                    </span>
                  </div>
                  {isFuel ? (
                    <>
                      <div className="mt-4 min-w-0">
                        <p
                          className={cn(
                            "text-base font-semibold break-words",
                            version.stationName
                              ? "text-foreground"
                              : "text-muted-foreground",
                          )}
                        >
                          {version.stationName ?? "未填写加油站"}
                        </p>
                        <p className="text-primary mt-2 text-2xl font-semibold tracking-tight">
                          {formatCny(version.totalCost)}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "mt-4 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold",
                          version.fuelGrade
                            ? "bg-primary-soft text-primary"
                            : "bg-surface-soft text-muted-foreground",
                        )}
                      >
                        {version.fuelGrade ?? "油号未填写"}
                      </span>
                      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                        <div className="col-span-2">
                          <dt className="text-muted-foreground">时间</dt>
                          <dd className="text-foreground mt-1">
                            {formatEnergyDateTime(version.occurredAt)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">里程</dt>
                          <dd className="text-foreground mt-1">
                            {version.odometerKm === null
                              ? "未填写"
                              : `${formatDecimal(version.odometerKm)} km`}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">加油量</dt>
                          <dd className="text-foreground mt-1">
                            {version.quantity === null
                              ? "未填写"
                              : `${formatDecimal(version.quantity)} L`}
                          </dd>
                        </div>
                        <div className="col-span-2">
                          <dt className="text-muted-foreground">单位价格</dt>
                          <dd className="text-foreground mt-1">
                            {version.unitPrice
                              ? `${formatCny(version.unitPrice)}/L`
                              : "暂无"}
                          </dd>
                        </div>
                      </dl>
                    </>
                  ) : (
                    <>
                      <p className="text-foreground mt-4 font-medium">
                        {formatEnergyDateTime(version.occurredAt)}
                      </p>
                      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                        <div>
                          <dt className="text-muted-foreground">里程</dt>
                          <dd className="text-foreground mt-1">
                            {version.odometerKm === null
                              ? "未填写"
                              : `${formatDecimal(version.odometerKm)} km`}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">数量</dt>
                          <dd className="text-foreground mt-1">
                            {version.quantity === null
                              ? "未填写"
                              : `${formatDecimal(version.quantity)} kWh`}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">总费用</dt>
                          <dd className="text-foreground mt-1">
                            {formatCny(version.totalCost)}
                            {version.costKind === "ESTIMATED" ? (
                              <span className="text-muted-foreground text-xs">
                                {" "}
                                估算
                              </span>
                            ) : null}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">单位价格</dt>
                          <dd className="text-foreground mt-1">
                            {version.unitPrice
                              ? formatCny(version.unitPrice)
                              : "暂无"}
                          </dd>
                        </div>
                      </dl>
                      <p className="text-muted-foreground mt-4 truncate text-sm">
                        {version.stationName ?? "未填写站点"}
                      </p>
                    </>
                  )}
                  <Link
                    className={cn(
                      buttonVariants({ variant: "outline" }),
                      "mt-5 w-full",
                    )}
                    href={`/dashboard/vehicles/${vehicle.id}/energy/${record.id}`}
                  >
                    查看详情
                  </Link>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {createType === "FUEL" ? (
        <CreateFuelRecordDialog
          onOpenChange={(open) => {
            if (!open) setCreateType(null);
          }}
          open
          powertrain={vehicle.powertrain}
          vehicleId={vehicle.id}
        />
      ) : null}
      {createType === "CHARGING" ? (
        <CreateChargingRecordDialog
          onOpenChange={(open) => {
            if (!open) setCreateType(null);
          }}
          open
          powertrain={vehicle.powertrain}
          tariffs={data.tariffs ?? []}
          vehicleId={vehicle.id}
        />
      ) : null}
    </div>
  );
}
