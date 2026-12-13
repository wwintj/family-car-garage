"use client";

import { useState } from "react";
import { ArrowLeft, Pencil } from "lucide-react";
import Link from "next/link";

import { CorrectServiceRecordDialog } from "@/components/service-records/correct-service-record-dialog";
import { ServiceItemSection } from "@/components/service-items/service-item-section";
import { MapLinks } from "@/components/maps/map-links";
import { Button, buttonVariants } from "@/components/ui/button";
import { VehicleStatusBadge } from "@/components/vehicles/vehicle-status-badge";
import {
  formatServiceCost,
  formatServiceDateTime,
  formatServiceOdometer,
} from "@/lib/service-record-format";
import { getServiceRecordTypeLabel } from "@/lib/service-record-labels";
import type {
  ServiceRecordDetailDto,
  ServiceRecordVersionDto,
} from "@/lib/service-record-types";
import type { ServiceItemSectionDto } from "@/lib/service-item-types";
import type { MapProviderName } from "@/lib/map-links";
import { cn } from "@/lib/utils";

function VersionSnapshot({
  current = false,
  version,
}: {
  current?: boolean;
  version: ServiceRecordVersionDto;
}) {
  const details: Array<[string, string]> = [
    ["类型", getServiceRecordTypeLabel(version.type)],
    ["发生时间", formatServiceDateTime(version.occurredAt)],
    ["当前里程", formatServiceOdometer(version.odometerKm)],
    ["项目名称", version.title],
    ["总费用", formatServiceCost(version.totalCost)],
    ["服务商或维修厂", version.providerName ?? "未填写"],
    ["地点", version.locationName ?? "未填写"],
  ];

  return (
    <article
      className={cn(
        "border-border rounded-xl border p-5 sm:p-6",
        current ? "bg-surface shadow-sm" : "bg-surface-soft",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="bg-primary-soft text-primary rounded-full px-2.5 py-1 text-xs font-medium">
            {getServiceRecordTypeLabel(version.type)}
          </span>
          <h2 className="text-foreground font-semibold">
            Version {version.versionNumber}
          </h2>
        </div>
        <span className="text-muted-foreground text-sm">
          {version.versionNumber === 1 ? "原始记录" : "更正版本"}
        </span>
      </div>
      <h3 className="text-foreground mt-5 text-lg font-semibold break-words">
        {version.title}
      </h3>
      <p className="text-primary mt-2 text-2xl font-semibold tracking-tight">
        {formatServiceCost(version.totalCost)}
      </p>
      <dl className="mt-5 grid gap-x-8 gap-y-4 sm:grid-cols-2">
        {details.map(([label, value]) => (
          <div className="min-w-0" key={label}>
            <dt className="text-muted-foreground text-sm">{label}</dt>
            <dd className="text-foreground mt-1 break-words">{value}</dd>
          </div>
        ))}
        {[
          ["维修/保养详情", version.description],
          ["备注", version.notes],
        ].map(([label, value]) => (
          <div className="min-w-0 sm:col-span-2" key={label}>
            <dt className="text-muted-foreground text-sm">{label}</dt>
            <dd className="text-foreground mt-1 break-words whitespace-pre-wrap">
              {value ?? "未填写"}
            </dd>
          </div>
        ))}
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
            {formatServiceDateTime(version.createdAt)}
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

export function ServiceRecordDetail({
  canCorrect,
  itemSection,
  record,
  mapProvider = "none",
}: {
  canCorrect: boolean;
  itemSection: ServiceItemSectionDto;
  record: ServiceRecordDetailDto;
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
        href={`/dashboard/vehicles/${record.vehicle.id}/service`}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        返回维修与保养记录
      </Link>

      <header className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-foreground text-2xl font-semibold tracking-tight break-words sm:text-3xl">
              {currentVersion.title}
            </h1>
            <VehicleStatusBadge status={record.vehicle.status} />
          </div>
          <p className="text-muted-foreground mt-2">
            {record.vehicle.name} · {record.vehicle.brand}{" "}
            {record.vehicle.model}
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            首次录入：{record.createdByDisplayName} ·{" "}
            {formatServiceDateTime(record.createdAt)}
          </p>
        </div>
        {canCorrect ? (
          <Button onClick={() => setIsCorrectOpen(true)}>
            <Pencil aria-hidden="true" className="size-4" />
            更正记录
          </Button>
        ) : null}
      </header>

      <section aria-labelledby="current-service-version" className="mt-8">
        <h2
          className="text-foreground mb-4 text-lg font-semibold"
          id="current-service-version"
        >
          当前有效版本
        </h2>
        <VersionSnapshot current version={currentVersion} />
        <MapLinks
          places={[currentVersion.providerName, currentVersion.locationName]}
          provider={mapProvider}
        />
      </section>

      <section aria-labelledby="service-version-history" className="mt-8">
        <h2
          className="text-foreground text-lg font-semibold"
          id="service-version-history"
        >
          版本历史
        </h2>
        <div className="mt-4 space-y-4">
          {record.versions.map((version) => (
            <VersionSnapshot key={version.id} version={version} />
          ))}
        </div>
      </section>

      <ServiceItemSection
        section={itemSection}
        serviceRecordId={record.id}
        vehicleId={record.vehicle.id}
        vehicleStatus={record.vehicle.status}
      />

      {isCorrectOpen ? (
        <CorrectServiceRecordDialog
          currentVersion={currentVersion}
          onOpenChange={setIsCorrectOpen}
          open
          recordId={record.id}
          vehicleId={record.vehicle.id}
        />
      ) : null}
    </div>
  );
}
