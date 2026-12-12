"use client";

import { useState } from "react";
import { ArrowLeft, Pencil } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/forms/form-controls";
import { Button } from "@/components/ui/button";
import { formatBusinessDateTime } from "@/lib/business-time";
import {
  FIT_STATUS_LABELS,
  INSTALLATION_ACTION_LABELS,
  OPERATION_KIND_LABELS,
  PART_CATEGORY_LABELS,
  PART_CONDITION_LABELS,
  PART_QUALITY_LABELS,
  REVERSIBLE_OPERATION_KINDS,
  channelLabel,
  type BatchDto,
  type FitStatusName,
  type OperationDto,
  type PartDetailDto,
  type RecordableOperationKind,
} from "@/lib/inventory-types";

import {
  FitDialog,
  InstallationDialog,
  LocationDialog,
  OperationDialog,
  PartDialog,
  ReasonDialog,
  ReverseDialog,
} from "./inventory-dialogs";
import {
  ProductLink,
  qty,
  unitCost,
  vehicleLabel,
  yuan,
} from "./inventory-shared";

const FIT_TONE: Record<FitStatusName, "success" | "neutral" | "danger"> = {
  CONFIRMED: "success",
  UNCONFIRMED: "neutral",
  INCOMPATIBLE: "danger",
};

function signed(value: string, unit: string): string {
  const text = qty(value.replace(/^-/, ""), unit);
  return value.startsWith("-") ? `−${text}` : `+${text}`;
}

type DialogState =
  | { type: "edit" }
  | {
      type: "operation";
      kind: RecordableOperationKind;
      source: OperationDto | null;
    }
  | { type: "reverse"; operation: OperationDto }
  | { type: "fit" }
  | { type: "install" }
  | { type: "voidInstall"; installationId: string }
  | { type: "location"; batch: BatchDto }
  | null;

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="border-border bg-surface mt-6 rounded-xl border p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-foreground font-semibold">{title}</h2>
        {action}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function PartDetailPage({ data }: { data: PartDetailDto }) {
  const [dialog, setDialog] = useState<DialogState>(null);
  const close = (open: boolean) => {
    if (!open) setDialog(null);
  };
  const unit = data.fields.stockUnit;
  const hasStock = Number(data.onHand) > 0;
  const canIssue = !data.isArchived && hasStock;

  const memberActions: {
    kind: RecordableOperationKind;
    label: string;
    enabled: boolean;
  }[] = [
    { kind: "ISSUE", label: "领用", enabled: canIssue },
    { kind: "SCRAP", label: "报废", enabled: hasStock },
    {
      kind: "RETURN_TO_SELLER",
      label: "退货给卖家",
      enabled: data.batches.some(
        (batch) => batch.purchaseId && Number(batch.onHand) > 0,
      ),
    },
    {
      kind: "OPEN_PACKAGE",
      label: "标记开封",
      enabled: data.batches.some((batch) => !batch.openedOn),
    },
  ];
  const adminActions: {
    kind: RecordableOperationKind;
    label: string;
    enabled: boolean;
  }[] = [
    {
      kind: "COUNT_ADJUST",
      label: "盘点调整",
      enabled: data.batches.length > 0,
    },
    { kind: "OPENING", label: "期初入库", enabled: !data.isArchived },
  ];

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Link
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm"
        href="/dashboard/parts"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        返回零件目录
      </Link>

      <header className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            {data.fields.name}
          </h1>
          <p className="text-muted-foreground mt-2 text-sm">
            {[
              PART_CATEGORY_LABELS[data.fields.category],
              PART_QUALITY_LABELS[data.fields.quality],
              data.fields.brand,
              data.fields.oemNumber ? `OEM ${data.fields.oemNumber}` : null,
              data.fields.manufacturerNumber
                ? `制造商编号 ${data.fields.manufacturerNumber}`
                : null,
              data.fields.specification,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {data.fields.notes ? (
            <p className="text-muted-foreground mt-1 text-sm whitespace-pre-wrap">
              {data.fields.notes}
            </p>
          ) : null}
        </div>
        <Button onClick={() => setDialog({ type: "edit" })} variant="outline">
          <Pencil aria-hidden="true" className="size-4" />
          修改零件
        </Button>
      </header>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <div className="border-border bg-surface rounded-xl border p-4">
          <p className="text-muted-foreground text-xs">现存</p>
          <p className="text-foreground mt-1 text-2xl font-semibold tabular-nums">
            {qty(data.onHand, unit)}
          </p>
          <div className="mt-1 flex gap-1">
            {data.isLow ? <Badge tone="danger">需要补货</Badge> : null}
            {data.isArchived ? <Badge>已归档</Badge> : null}
          </div>
        </div>
        <div className="border-border bg-surface rounded-xl border p-4">
          <p className="text-muted-foreground text-xs">
            库存金额（按批次成本）
          </p>
          <p className="text-foreground mt-1 text-2xl font-semibold tabular-nums">
            {yuan(data.stockValue)}
          </p>
          {data.hasUnknownCost ? (
            <p className="text-muted-foreground mt-1 text-xs">
              有批次成本未知，未计入
            </p>
          ) : null}
        </div>
        <div className="border-border bg-surface rounded-xl border p-4">
          <p className="text-muted-foreground text-xs">低库存阈值</p>
          <p className="text-foreground mt-1 text-2xl font-semibold tabular-nums">
            {data.fields.lowStockThreshold
              ? qty(data.fields.lowStockThreshold, unit)
              : "未设置"}
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {memberActions.map((action) => (
          <Button
            disabled={!action.enabled}
            key={action.kind}
            onClick={() =>
              setDialog({ type: "operation", kind: action.kind, source: null })
            }
            variant={action.kind === "ISSUE" ? "default" : "outline"}
          >
            {action.label}
          </Button>
        ))}
        {data.canAdmin
          ? adminActions.map((action) => (
              <Button
                disabled={!action.enabled}
                key={action.kind}
                onClick={() =>
                  setDialog({
                    type: "operation",
                    kind: action.kind,
                    source: null,
                  })
                }
                variant="outline"
              >
                {action.label}
              </Button>
            ))
          : null}
      </div>

      {data.lastPurchase ? (
        <Section title="上次购买">
          <p className="text-sm">
            {data.lastPurchase.purchasedOn} ·{" "}
            {channelLabel(
              data.lastPurchase.channel,
              data.lastPurchase.channelName,
            )}
            {data.lastPurchase.sellerName
              ? ` · ${data.lastPurchase.sellerName}`
              : ""}{" "}
            · 单价 {unitCost(data.lastPurchase.unitCost)}
          </p>
          {data.lastPurchase.productUrl ? (
            <p className="mt-1 text-sm">
              <ProductLink url={data.lastPurchase.productUrl} />
            </p>
          ) : null}
          {data.lastPurchase.shareCode ? (
            <p className="text-muted-foreground mt-1 text-sm break-all">
              口令：{data.lastPurchase.shareCode}
            </p>
          ) : null}
        </Section>
      ) : null}

      <Section title={`批次（${data.batches.length}）`}>
        {data.batches.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            还没有库存。录入采购后会自动按行入库。
          </p>
        ) : (
          <ul className="divide-border divide-y">
            {data.batches.map((batch) => (
              <li
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                key={batch.id}
              >
                <div className="text-sm">
                  <p className="text-foreground">
                    {batch.purchaseLabel ? (
                      <Link
                        className="text-primary hover:underline"
                        href={`/dashboard/parts/purchases#${batch.purchaseId}`}
                      >
                        {batch.purchaseLabel}
                      </Link>
                    ) : (
                      `${batch.receivedOn} 期初入库`
                    )}{" "}
                    · {PART_CONDITION_LABELS[batch.condition]}
                  </p>
                  <p className="text-muted-foreground mt-0.5 text-xs">
                    入库 {qty(batch.quantityReceived, unit)} · 单位成本{" "}
                    {unitCost(batch.unitCost)} · 位置 {batch.location ?? "未填"}
                    {batch.openedOn ? ` · ${batch.openedOn} 开封` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-foreground font-medium tabular-nums">
                    现存 {qty(batch.onHand, unit)}
                  </span>
                  <Button
                    onClick={() => setDialog({ type: "location", batch })}
                    size="sm"
                    variant="ghost"
                  >
                    位置
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={`库存流水（${data.operations.length}）`}>
        {data.operations.length === 0 ? (
          <p className="text-muted-foreground text-sm">还没有流水。</p>
        ) : (
          <ul className="divide-border divide-y">
            {data.operations.map((operation) => {
              const reversed = operation.reversedByOperationId !== null;
              const canReturn =
                operation.kind === "ISSUE" &&
                !reversed &&
                Number(operation.returnableQuantity ?? "0") > 0 &&
                operation.vehicle?.kind !== "hidden";
              const canReverse =
                data.canAdmin &&
                !reversed &&
                REVERSIBLE_OPERATION_KINDS.includes(operation.kind);
              return (
                <li
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:justify-between"
                  key={operation.id}
                >
                  <div className="min-w-0 text-sm">
                    <p
                      className={
                        reversed
                          ? "text-muted-foreground line-through"
                          : "text-foreground"
                      }
                    >
                      {operation.occurredOn} ·{" "}
                      {OPERATION_KIND_LABELS[operation.kind]}
                      {operation.kind !== "OPEN_PACKAGE"
                        ? ` ${signed(operation.netQuantity, unit)}`
                        : ""}
                      {vehicleLabel(operation.vehicle)
                        ? ` · ${vehicleLabel(operation.vehicle)}`
                        : ""}
                      {operation.odometerKm
                        ? ` · ${Number(operation.odometerKm).toLocaleString("zh-CN")} 公里`
                        : ""}
                      {operation.refundAmount
                        ? ` · 退款 ${yuan(operation.refundAmount)}`
                        : ""}
                    </p>
                    <p className="text-muted-foreground mt-0.5 text-xs">
                      {operation.createdByName} ·{" "}
                      {formatBusinessDateTime(operation.createdAt)}
                      {operation.reason ? ` · ${operation.reason}` : ""}
                      {operation.notes ? ` · ${operation.notes}` : ""}
                      {reversed ? " · 已冲销" : ""}
                      {operation.kind === "ISSUE" &&
                      !reversed &&
                      operation.returnableQuantity &&
                      operation.returnableQuantity !==
                        operation.netQuantity.replace("-", "")
                        ? ` · 可退回 ${qty(operation.returnableQuantity, unit)}`
                        : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {canReturn ? (
                      <Button
                        onClick={() =>
                          setDialog({
                            type: "operation",
                            kind: "RETURN_FROM_USE",
                            source: operation,
                          })
                        }
                        size="sm"
                        variant="outline"
                      >
                        退回
                      </Button>
                    ) : null}
                    {canReverse ? (
                      <Button
                        onClick={() =>
                          setDialog({ type: "reverse", operation })
                        }
                        size="sm"
                        variant="ghost"
                      >
                        冲销
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section
        action={
          data.vehicleOptions.length > 0 ? (
            <Button
              onClick={() => setDialog({ type: "fit" })}
              size="sm"
              variant="outline"
            >
              记录适配
            </Button>
          ) : null
        }
        title="适配车辆"
      >
        {data.fits.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            还没有适配记录。系统不会根据名称推断适配。
          </p>
        ) : (
          <ul className="space-y-3">
            {data.fits.map((fit) => (
              <li key={fit.vehicleId}>
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-foreground font-medium">
                    {fit.vehicleName}
                  </span>
                  <Badge tone={FIT_TONE[fit.status]}>
                    {FIT_STATUS_LABELS[fit.status]}
                  </Badge>
                </p>
                {fit.evidence ? (
                  <p className="text-muted-foreground mt-1 text-sm whitespace-pre-wrap">
                    依据：{fit.evidence}
                  </p>
                ) : null}
                <p className="text-muted-foreground mt-0.5 text-xs">
                  {fit.createdByName} · {formatBusinessDateTime(fit.createdAt)}
                  {fit.history.length > 1
                    ? ` · 共 ${fit.history.length} 次记录`
                    : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        action={
          data.vehicleOptions.length > 0 ? (
            <Button
              onClick={() => setDialog({ type: "install" })}
              size="sm"
              variant="outline"
            >
              记录安装 / 拆除
            </Button>
          ) : null
        }
        title="安装履历"
      >
        {data.installations.length === 0 ? (
          <p className="text-muted-foreground text-sm">还没有安装记录。</p>
        ) : (
          <ul className="divide-border divide-y">
            {data.installations.map((installation) => (
              <li
                className="flex items-start justify-between gap-3 py-3"
                key={installation.id}
              >
                <div className="text-sm">
                  <p
                    className={
                      installation.voided
                        ? "text-muted-foreground line-through"
                        : "text-foreground"
                    }
                  >
                    {installation.performedOn} ·{" "}
                    {INSTALLATION_ACTION_LABELS[installation.action]} ·{" "}
                    {vehicleLabel(installation.vehicle)}
                    {installation.position ? ` · ${installation.position}` : ""}
                    {installation.odometerKm
                      ? ` · ${Number(installation.odometerKm).toLocaleString("zh-CN")} 公里`
                      : ""}
                  </p>
                  <p className="text-muted-foreground mt-0.5 text-xs">
                    {installation.createdByName}
                    {installation.notes ? ` · ${installation.notes}` : ""}
                    {installation.voided
                      ? ` · 已作废：${installation.voided.reason ?? ""}`
                      : ""}
                  </p>
                </div>
                {data.canAdmin && !installation.voided ? (
                  <Button
                    onClick={() =>
                      setDialog({
                        type: "voidInstall",
                        installationId: installation.id,
                      })
                    }
                    size="sm"
                    variant="ghost"
                  >
                    作废
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="价格历史">
        {data.priceHistory.length === 0 ? (
          <p className="text-muted-foreground text-sm">还没有采购记录。</p>
        ) : (
          <ul className="divide-border divide-y">
            {data.priceHistory.map((point, index) => (
              <li
                className="flex justify-between gap-3 py-2 text-sm"
                key={`${point.purchaseId}-${index}`}
              >
                <span
                  className={
                    point.status === "VOIDED"
                      ? "text-muted-foreground line-through"
                      : "text-foreground"
                  }
                >
                  {point.purchasedOn} ·{" "}
                  {channelLabel(point.channel, point.channelName)}
                  {point.sellerName ? ` · ${point.sellerName}` : ""} ·{" "}
                  {qty(point.purchaseQuantity, point.purchaseUnit)} 共{" "}
                  {yuan(point.lineTotal)}
                </span>
                <span className="text-foreground shrink-0 tabular-nums">
                  {unitCost(point.unitCost)} / {unit}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {dialog?.type === "edit" ? (
        <PartDialog
          onOpenChange={close}
          open
          part={{
            id: data.id,
            fields: data.fields,
            isArchived: data.isArchived,
          }}
        />
      ) : null}
      {dialog?.type === "operation" ? (
        <OperationDialog
          batches={data.batches}
          kind={dialog.kind}
          onOpenChange={close}
          open
          partId={data.id}
          source={dialog.source}
          stockUnit={unit}
          vehicles={data.vehicleOptions}
        />
      ) : null}
      {dialog?.type === "reverse" ? (
        <ReverseDialog onOpenChange={close} open operation={dialog.operation} />
      ) : null}
      {dialog?.type === "fit" ? (
        <FitDialog
          onOpenChange={close}
          open
          partId={data.id}
          vehicles={data.vehicleOptions}
        />
      ) : null}
      {dialog?.type === "install" ? (
        <InstallationDialog
          issues={data.operations}
          onOpenChange={close}
          open
          partId={data.id}
          vehicles={data.vehicleOptions}
        />
      ) : null}
      {dialog?.type === "voidInstall" ? (
        <ReasonDialog
          description="作废后记录保留并划线显示。"
          onOpenChange={close}
          open
          submitLabel="作废"
          success="安装记录已作废"
          title="作废安装记录"
          url={`/api/admin/part-installations/${encodeURIComponent(dialog.installationId)}/void`}
        />
      ) : null}
      {dialog?.type === "location" ? (
        <LocationDialog
          batch={dialog.batch}
          onOpenChange={close}
          open
          partId={data.id}
        />
      ) : null}
    </div>
  );
}
