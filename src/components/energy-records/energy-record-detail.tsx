"use client";

import { useState } from "react";
import { ArrowLeft, Pencil } from "lucide-react";
import Link from "next/link";

import { CorrectEnergyRecordDialog } from "@/components/energy-records/correct-energy-record-dialog";
import { CHARGING_SITE_LABELS } from "@/components/energy-records/energy-record-form-fields";
import { MapLinks } from "@/components/maps/map-links";
import { Button, buttonVariants } from "@/components/ui/button";
import { VehicleStatusBadge } from "@/components/vehicles/vehicle-status-badge";
import {
  formatCny,
  formatDecimal,
  formatEnergyDateTime,
} from "@/lib/energy-record-format";
import {
  getChargingModeLabel,
  getEnergyRecordTypeLabel,
} from "@/lib/energy-record-labels";
import type {
  EnergyRecordDetailDto,
  EnergyRecordVersionDto,
} from "@/lib/energy-record-types";
import type { MapProviderName } from "@/lib/map-links";
import { cn } from "@/lib/utils";

function VersionSnapshot({
  type,
  version,
  current = false,
}: {
  type: EnergyRecordDetailDto["type"];
  version: EnergyRecordVersionDto;
  current?: boolean;
}) {
  const details: Array<[string, string]> = [
    ["发生时间", formatEnergyDateTime(version.occurredAt)],
    [
      "里程",
      version.odometerKm === null
        ? "未填写"
        : `${formatDecimal(version.odometerKm)} km`,
    ],
    [
      type === "FUEL" ? "加油量" : "充电量",
      version.quantity === null
        ? "未填写"
        : `${formatDecimal(version.quantity)} ${type === "FUEL" ? "L" : "kWh"}`,
    ],
    ["总费用", formatCny(version.totalCost)],
    [
      type === "FUEL" ? "每升价格" : "每度价格",
      version.unitPrice
        ? `${formatCny(version.unitPrice)}/${type === "FUEL" ? "L" : "kWh"}`
        : "暂无",
    ],
    [
      type === "FUEL" ? "加油站" : "充电站或运营商",
      version.stationName ?? "未填写",
    ],
    ["地点", version.locationName ?? "未填写"],
  ];

  if (type === "FUEL") {
    details.push(
      ["油品标号", version.fuelGrade ?? "未填写"],
      [
        "是否加满",
        version.isFullTank === null
          ? "未填写"
          : version.isFullTank
            ? "是"
            : "否",
      ],
    );
  } else {
    details.push(
      [
        "充电方式",
        version.chargingMode
          ? getChargingModeLabel(version.chargingMode)
          : "未填写",
      ],
      [
        "起始电量",
        version.startSoc === null ? "未填写" : `${version.startSoc}%`,
      ],
      ["结束电量", version.endSoc === null ? "未填写" : `${version.endSoc}%`],
      [
        "充电时长",
        version.durationMinutes === null
          ? "未填写"
          : `${version.durationMinutes} 分钟`,
      ],
      [
        "充电地点类型",
        version.chargingSite
          ? CHARGING_SITE_LABELS[version.chargingSite]
          : "未填写",
      ],
      [
        "费用来源",
        version.costKind === "ESTIMATED"
          ? version.tariffBreakdown && version.tariffBreakdown.length > 0
            ? `按电价估算：${version.tariffBreakdown
                .map(
                  (line) =>
                    `${line.name} ${line.kwh} kWh × ${line.price} 元 = ${line.cost} 元`,
                )
                .join("；")}`
            : "估算（手填）"
          : "实际支付",
      ],
      ["充电量来源", version.qtyEstimated ? "估计值" : "读数"],
      [
        "电池得到的电量",
        version.batteryKwh
          ? `${formatDecimal(version.batteryKwh)} kWh`
          : "未填写",
      ],
    );
  }

  return (
    <article
      className={cn(
        "border-border rounded-xl border p-5 sm:p-6",
        current ? "bg-surface shadow-sm" : "bg-surface-soft",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-foreground font-semibold">
          Version {version.versionNumber}
        </h2>
        <span className="text-muted-foreground text-sm">
          {version.versionNumber === 1 ? "原始记录" : "更正版本"}
        </span>
      </div>
      <dl className="mt-5 grid gap-x-8 gap-y-4 sm:grid-cols-2">
        {details.map(([label, value]) => (
          <div className="min-w-0" key={label}>
            <dt className="text-muted-foreground text-sm">{label}</dt>
            <dd className="text-foreground mt-1 break-words">{value}</dd>
          </div>
        ))}
        <div className="min-w-0 sm:col-span-2">
          <dt className="text-muted-foreground text-sm">备注</dt>
          <dd className="text-foreground mt-1 break-words whitespace-pre-wrap">
            {version.notes ?? "未填写"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-sm">
            {version.versionNumber === 1 ? "录入人" : "更正人"}
          </dt>
          <dd className="text-foreground mt-1">
            {version.createdByDisplayName}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-sm">
            {version.versionNumber === 1 ? "录入时间" : "更正时间"}
          </dt>
          <dd className="text-foreground mt-1">
            {formatEnergyDateTime(version.createdAt)}
          </dd>
        </div>
        {version.versionNumber > 1 ? (
          <div className="min-w-0 sm:col-span-2">
            <dt className="text-muted-foreground text-sm">更正原因</dt>
            <dd className="text-foreground mt-1 break-words whitespace-pre-wrap">
              {version.correctionReason}
            </dd>
          </div>
        ) : null}
      </dl>
    </article>
  );
}

export function EnergyRecordDetail({
  canCorrect,
  record,
  mapProvider = "none",
}: {
  canCorrect: boolean;
  record: EnergyRecordDetailDto;
  mapProvider?: MapProviderName;
}) {
  const [isCorrectOpen, setIsCorrectOpen] = useState(false);
  const currentVersion = record.versions[0];

  if (!currentVersion) {
    return null;
  }

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Link
        className={cn(buttonVariants({ variant: "ghost" }), "-ml-3")}
        href={`/dashboard/vehicles/${record.vehicle.id}/energy`}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        返回能源记录
      </Link>

      <header className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
              {getEnergyRecordTypeLabel(record.type)}记录详情
            </h1>
            <VehicleStatusBadge status={record.vehicle.status} />
          </div>
          <p className="text-muted-foreground mt-2">
            {record.vehicle.name} · {record.vehicle.brand}{" "}
            {record.vehicle.model}
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            首次录入：{record.createdByDisplayName} ·{" "}
            {formatEnergyDateTime(record.createdAt)}
          </p>
        </div>
        {canCorrect ? (
          <Button onClick={() => setIsCorrectOpen(true)}>
            <Pencil aria-hidden="true" className="size-4" />
            更正记录
          </Button>
        ) : null}
      </header>

      <section aria-labelledby="current-energy-version" className="mt-8">
        <h2
          className="text-foreground mb-4 text-lg font-semibold"
          id="current-energy-version"
        >
          当前有效版本
        </h2>
        <VersionSnapshot current type={record.type} version={currentVersion} />
        <MapLinks
          places={[currentVersion.stationName, currentVersion.locationName]}
          provider={mapProvider}
        />
      </section>

      <section aria-labelledby="energy-version-history" className="mt-8">
        <h2
          className="text-foreground text-lg font-semibold"
          id="energy-version-history"
        >
          版本历史
        </h2>
        <div className="mt-4 space-y-4">
          {record.versions.map((version) => (
            <VersionSnapshot
              key={version.id}
              type={record.type}
              version={version}
            />
          ))}
        </div>
      </section>

      {isCorrectOpen ? (
        <CorrectEnergyRecordDialog
          currentVersion={currentVersion}
          onOpenChange={setIsCorrectOpen}
          open
          powertrain={record.vehicle.powertrain}
          recordId={record.id}
          type={record.type}
          vehicleId={record.vehicle.id}
        />
      ) : null}
    </div>
  );
}
