"use client";

import { useState } from "react";
import { ArrowLeft, ExternalLink, Pencil } from "lucide-react";
import Link from "next/link";

import { CorrectServiceItemDialog } from "@/components/service-items/correct-service-item-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { VehicleStatusBadge } from "@/components/vehicles/vehicle-status-badge";
import {
  formatServiceItemCost,
  formatServiceItemCreatedAt,
  formatServiceItemQuantity,
  getSafePurchaseUrl,
} from "@/lib/service-item-format";
import {
  getServiceItemCategoryLabel,
  getServiceItemSourceLabel,
} from "@/lib/service-item-labels";
import type {
  ServiceItemDetailDto,
  ServiceItemVersionDto,
} from "@/lib/service-item-types";
import { cn } from "@/lib/utils";

function VersionSnapshot({
  current = false,
  version,
}: {
  current?: boolean;
  version: ServiceItemVersionDto;
}) {
  const safePurchaseUrl = getSafePurchaseUrl(version.purchaseUrl);
  const details: Array<[string, string]> = [
    ["分类", getServiceItemCategoryLabel(version.category)],
    [
      "数量与单位",
      `${formatServiceItemQuantity(version.quantity)} ${version.unit}`,
    ],
    ["来源", getServiceItemSourceLabel(version.source)],
    [
      "总费用",
      version.totalCost === null
        ? "未填写"
        : formatServiceItemCost(version.totalCost),
    ],
    ["品牌", version.brand ?? "未填写"],
    ["型号", version.modelNumber ?? "未填写"],
    ["零件编号", version.partNumber ?? "未填写"],
    ["供应商", version.supplierName ?? "未填写"],
  ];

  return (
    <article
      className={cn(
        "border-border min-w-0 rounded-xl border p-5 sm:p-6",
        current ? "bg-surface shadow-sm" : "bg-surface-soft",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="bg-primary-soft text-primary rounded-full px-2.5 py-1 text-xs font-medium">
            {getServiceItemCategoryLabel(version.category)}
          </span>
          <h2 className="text-foreground font-semibold">
            Version {version.versionNumber}
          </h2>
        </div>
        <span className="text-muted-foreground text-sm">
          {version.versionNumber === 1 ? "原始明细" : "更正版本"}
        </span>
      </div>
      <h3 className="text-foreground mt-5 text-lg font-semibold break-words">
        {version.name}
      </h3>
      <p className="text-primary mt-2 text-2xl font-semibold tracking-tight break-words">
        {formatServiceItemQuantity(version.quantity)} {version.unit}
      </p>
      <dl className="mt-5 grid gap-x-8 gap-y-4 sm:grid-cols-2">
        {details.map(([label, value]) => (
          <div className="min-w-0" key={label}>
            <dt className="text-muted-foreground text-sm">{label}</dt>
            <dd className="text-foreground mt-1 break-words">{value}</dd>
          </div>
        ))}
        <div className="min-w-0 sm:col-span-2">
          <dt className="text-muted-foreground text-sm">购买链接</dt>
          <dd className="text-foreground mt-1 break-words">
            {safePurchaseUrl ? (
              <a
                className="text-primary inline-flex items-center gap-1.5 font-medium hover:underline"
                href={safePurchaseUrl}
                rel="noopener noreferrer"
                target="_blank"
              >
                打开购买链接
                <ExternalLink aria-hidden="true" className="size-3.5" />
              </a>
            ) : (
              "未填写"
            )}
          </dd>
        </div>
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
            {formatServiceItemCreatedAt(version.createdAt)}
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

export function ServiceItemDetail({
  canCorrect,
  item,
}: {
  canCorrect: boolean;
  item: ServiceItemDetailDto;
}) {
  const [isCorrectOpen, setIsCorrectOpen] = useState(false);
  const currentVersion = item.versions[0];

  if (!currentVersion) {
    return null;
  }

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Link
        className={cn(buttonVariants({ variant: "ghost" }), "-ml-3")}
        href={`/dashboard/vehicles/${item.vehicle.id}/service/${item.serviceRecord.id}`}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        返回维修保养详情
      </Link>

      <header className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-foreground text-2xl font-semibold tracking-tight break-words sm:text-3xl">
              {currentVersion.name}
            </h1>
            <VehicleStatusBadge status={item.vehicle.status} />
          </div>
          <p className="text-muted-foreground mt-2 break-words">
            {item.serviceRecord.title} · {item.vehicle.name}
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            首次录入：{item.createdByDisplayName} ·{" "}
            {formatServiceItemCreatedAt(item.createdAt)}
          </p>
        </div>
        {canCorrect ? (
          <Button onClick={() => setIsCorrectOpen(true)}>
            <Pencil aria-hidden="true" className="size-4" />
            更正明细
          </Button>
        ) : null}
      </header>

      <section aria-labelledby="current-service-item-version" className="mt-8">
        <h2
          className="text-foreground mb-4 text-lg font-semibold"
          id="current-service-item-version"
        >
          当前有效版本
        </h2>
        <VersionSnapshot current version={currentVersion} />
      </section>

      <section aria-labelledby="service-item-version-history" className="mt-8">
        <h2
          className="text-foreground text-lg font-semibold"
          id="service-item-version-history"
        >
          版本历史
        </h2>
        <div className="mt-4 space-y-4">
          {item.versions.map((version) => (
            <VersionSnapshot key={version.id} version={version} />
          ))}
        </div>
      </section>

      {isCorrectOpen ? (
        <CorrectServiceItemDialog
          currentVersion={currentVersion}
          itemId={item.id}
          onOpenChange={setIsCorrectOpen}
          open
          serviceRecordId={item.serviceRecord.id}
          vehicleId={item.vehicle.id}
        />
      ) : null}
    </div>
  );
}
