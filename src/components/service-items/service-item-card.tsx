"use client";

import { ExternalLink } from "lucide-react";
import Link from "next/link";

import {
  formatServiceItemCost,
  formatServiceItemQuantity,
  getSafePurchaseUrl,
} from "@/lib/service-item-format";
import {
  getServiceItemCategoryLabel,
  getServiceItemSourceLabel,
} from "@/lib/service-item-labels";
import type { ServiceItemListItemDto } from "@/lib/service-item-types";

export function ServiceItemCard({
  item,
  serviceRecordId,
  vehicleId,
}: {
  item: ServiceItemListItemDto;
  serviceRecordId: string;
  vehicleId: string;
}) {
  const version = item.currentVersion;
  const safePurchaseUrl = getSafePurchaseUrl(version.purchaseUrl);
  const optionalDetails = [
    ["品牌", version.brand],
    ["型号", version.modelNumber],
    ["零件编号", version.partNumber],
    ["供应商", version.supplierName],
  ].filter((entry): entry is [string, string] => entry[1] !== null);

  return (
    <article className="border-border bg-surface min-w-0 rounded-xl border p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="bg-primary-soft text-primary rounded-full px-2.5 py-1 text-xs font-medium">
          {getServiceItemCategoryLabel(version.category)}
        </span>
        <span className="text-muted-foreground text-xs">
          Version {version.versionNumber}
          {version.versionNumber > 1 ? " · 已更正" : ""}
        </span>
      </div>
      <h3 className="text-foreground mt-4 text-lg font-semibold break-words">
        {version.name}
      </h3>
      <p className="text-foreground mt-1 font-medium break-words">
        {formatServiceItemQuantity(version.quantity)} {version.unit}
      </p>
      <dl className="mt-4 space-y-2 text-sm">
        {optionalDetails.map(([label, value]) => (
          <div className="flex min-w-0 gap-2" key={label}>
            <dt className="text-muted-foreground shrink-0">{label}：</dt>
            <dd className="text-foreground min-w-0 break-words">{value}</dd>
          </div>
        ))}
        <div className="flex min-w-0 gap-2">
          <dt className="text-muted-foreground shrink-0">来源：</dt>
          <dd className="text-foreground break-words">
            {getServiceItemSourceLabel(version.source)}
          </dd>
        </div>
        <div className="flex min-w-0 gap-2">
          <dt className="text-muted-foreground shrink-0">费用：</dt>
          <dd
            className={
              version.totalCost === null
                ? "text-muted-foreground"
                : "text-primary font-semibold"
            }
          >
            {version.totalCost === null
              ? "费用未填写"
              : formatServiceItemCost(version.totalCost)}
          </dd>
        </div>
      </dl>
      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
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
        ) : null}
        <Link
          className="text-primary font-medium hover:underline"
          href={`/dashboard/vehicles/${vehicleId}/service/${serviceRecordId}/items/${item.id}`}
        >
          查看详情
        </Link>
      </div>
    </article>
  );
}
