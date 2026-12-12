"use client";

import { useId, useState } from "react";
import Link from "next/link";

import { Badge, TextField } from "@/components/forms/form-controls";
import { qty, yuan } from "@/components/inventory/inventory-shared";
import {
  DialogFooter,
  useKnowledgeSubmit,
} from "@/components/knowledge/knowledge-shared";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { formatBusinessDateTime } from "@/lib/business-time";
import {
  MAINTENANCE_EVENT_KIND_LABELS,
  type MaintenanceEventKindName,
} from "@/lib/maintenance-types";
import type {
  WorkOrderInfoVersionDto,
  WorkOrderSectionDto,
  WorkOrderStockLineDto,
} from "@/lib/work-order-types";

function InfoDialog({
  recordId,
  current,
  open,
  onOpenChange,
}: {
  recordId: string;
  current: WorkOrderInfoVersionDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [orderNumber, setOrderNumber] = useState(current?.orderNumber ?? "");
  const [laborHours, setLaborHours] = useState(current?.laborHours ?? "");
  const [laborCost, setLaborCost] = useState(current?.laborCost ?? "");
  const [reason, setReason] = useState("");
  const formId = `${id}-info`;

  return (
    <Dialog
      className="max-w-md"
      description="追加一个新版本，旧版本保留。实付总额请在记录本身更正。"
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
          submitLabel="保存更正"
        />
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title="更正工单信息"
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void submit(
            `/api/admin/work-orders/${encodeURIComponent(recordId)}/info`,
            "POST",
            {
              orderNumber: orderNumber.trim() || null,
              laborHours: laborHours.trim() || null,
              laborCost: laborCost.trim() || null,
              correctionReason: reason,
            },
            "工单信息已更正",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <TextField
          id={`${id}-number`}
          label="工单编号"
          maxLength={60}
          onChange={setOrderNumber}
          value={orderNumber}
        />
        <div className="grid grid-cols-2 gap-3">
          <TextField
            id={`${id}-hours`}
            inputMode="decimal"
            label="工时（小时）"
            onChange={setLaborHours}
            value={laborHours}
          />
          <TextField
            id={`${id}-cost`}
            inputMode="decimal"
            label="工时费（元）"
            onChange={setLaborCost}
            value={laborCost}
          />
        </div>
        <TextField
          id={`${id}-reason`}
          label="更正原因"
          maxLength={500}
          onChange={setReason}
          required
          value={reason}
        />
      </form>
    </Dialog>
  );
}

function StockDialog({
  line,
  open,
  onOpenChange,
}: {
  line: WorkOrderStockLineDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [quantity, setQuantity] = useState(qty(line.quantity));
  const [reason, setReason] = useState("");
  const formId = `${id}-stock`;

  return (
    <Dialog
      className="max-w-md"
      description="原领用会被冲销（反向流水），再按新数量先进先出重新领用，全部在一次操作中完成，原流水保留。填 0 表示取消这次领用。已有退回或安装记录时，需要先在零件库存里处理。"
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
          submitLabel="更正"
        />
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title={`更正领用：${line.partName}`}
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void submit(
            `/api/admin/work-order-parts/${encodeURIComponent(line.id)}/correct`,
            "POST",
            { quantity, batchId: null, correctionReason: reason },
            "领用数量已更正",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <TextField
          hint={`单位：${line.stockUnit}`}
          id={`${id}-quantity`}
          inputMode="decimal"
          label="正确的数量"
          onChange={setQuantity}
          required
          value={quantity}
        />
        <TextField
          id={`${id}-reason`}
          label="更正原因"
          maxLength={500}
          onChange={setReason}
          required
          value={reason}
        />
      </form>
    </Dialog>
  );
}

export function WorkOrderSection({
  vehicleId,
  recordId,
  section,
  canCorrect,
}: {
  vehicleId: string;
  recordId: string;
  section: WorkOrderSectionDto;
  canCorrect: boolean;
}) {
  const [infoOpen, setInfoOpen] = useState(false);
  const [stockLine, setStockLine] = useState<WorkOrderStockLineDto | null>(
    null,
  );
  const current = section.info[0] ?? null;
  const isWorkOrder =
    section.draftId !== null ||
    section.info.length > 0 ||
    section.stockLines.length > 0;

  if (
    !isWorkOrder &&
    section.upkeep.length === 0 &&
    section.files.length === 0 &&
    !canCorrect
  ) {
    return null;
  }

  return (
    <section
      aria-labelledby="work-order-links"
      className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            className="text-foreground text-lg font-semibold"
            id="work-order-links"
          >
            工单联动
          </h2>
          <p className="text-muted-foreground mt-1 text-sm">
            工时、库存领用、保养完成与附件。库存领用不计入实付总额，按批次成本另计消耗。
          </p>
        </div>
        {canCorrect ? (
          <Button onClick={() => setInfoOpen(true)} variant="outline">
            {current ? "更正工单信息" : "补录工单信息"}
          </Button>
        ) : null}
      </div>

      <dl className="mt-5 grid gap-4 sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground text-sm">工单编号</dt>
          <dd className="text-foreground mt-1 break-words">
            {current?.orderNumber ?? "未填写"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-sm">工时</dt>
          <dd className="text-foreground mt-1">
            {current?.laborHours ? `${current.laborHours} 小时` : "未填写"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-sm">工时费</dt>
          <dd className="text-foreground mt-1">
            {current?.laborCost ? yuan(current.laborCost) : "未填写"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-sm">库存消耗成本</dt>
          <dd className="text-foreground mt-1">
            {yuan(section.stockCost)}
            {section.stockUnknownCostCount > 0 ? (
              <span className="text-muted-foreground block text-xs">
                另有 {section.stockUnknownCostCount} 笔成本未知
              </span>
            ) : null}
          </dd>
        </div>
      </dl>
      {section.info.length > 1 ? (
        <details className="mt-3 text-sm">
          <summary className="text-muted-foreground cursor-pointer">
            工单信息历史版本（{section.info.length}）
          </summary>
          <ul className="mt-2 space-y-1">
            {section.info.map((version) => (
              <li className="text-muted-foreground" key={version.versionNumber}>
                V{version.versionNumber} · {version.orderNumber ?? "无编号"} ·{" "}
                {version.laborHours ?? "—"} 小时 ·{" "}
                {version.laborCost ? yuan(version.laborCost) : "—"} ·{" "}
                {version.createdByName}{" "}
                {formatBusinessDateTime(version.createdAt)}
                {version.correctionReason
                  ? ` · 原因：${version.correctionReason}`
                  : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <h3 className="text-foreground mt-6 font-semibold">库存领用</h3>
      {section.stockLines.length === 0 ? (
        <p className="text-muted-foreground mt-2 text-sm">没有库存领用。</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {section.stockLines.map((line) => {
            const superseded = line.replacedByLineId !== null;
            return (
              <li
                className={
                  superseded
                    ? "border-border bg-surface-soft rounded-lg border p-3 text-sm opacity-70"
                    : "border-border rounded-lg border p-3 text-sm"
                }
                key={line.id}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    className="text-primary font-medium hover:underline"
                    href={`/dashboard/parts/${line.partId}`}
                  >
                    {line.partName}
                  </Link>
                  <span className="text-foreground">
                    {qty(line.quantity, line.stockUnit)}
                  </span>
                  <span className="text-muted-foreground">
                    成本 {yuan(line.cost)}
                    {line.unknownCostCount > 0 ? "（部分未知）" : ""}
                  </span>
                  {line.replacesLineId ? (
                    <Badge tone="primary">更正</Badge>
                  ) : null}
                  {superseded ? <Badge>已被更正</Badge> : null}
                  {line.reversed && !superseded ? (
                    <Badge tone="danger">已冲销</Badge>
                  ) : null}
                  {line.installCount > 0 ? (
                    <Badge tone="success">已安装</Badge>
                  ) : null}
                  {line.returnedQuantity !== "0.000" ? (
                    <Badge>已退回 {qty(line.returnedQuantity)}</Badge>
                  ) : null}
                  {canCorrect && !superseded ? (
                    <Button
                      className="ml-auto"
                      onClick={() => setStockLine(line)}
                      size="sm"
                      variant="ghost"
                    >
                      更正数量
                    </Button>
                  ) : null}
                </div>
                {line.correctionReason ? (
                  <p className="text-muted-foreground mt-1">
                    更正原因：{line.correctionReason}（{line.createdByName}）
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <h3 className="text-foreground mt-6 font-semibold">完成的保养项目</h3>
      {section.upkeep.length === 0 ? (
        <p className="text-muted-foreground mt-2 text-sm">没有关联保养项目。</p>
      ) : (
        <ul className="mt-3 space-y-1 text-sm">
          {section.upkeep.map((event) => (
            <li
              className="flex flex-wrap items-center gap-2"
              key={event.eventId}
            >
              <span className="text-foreground">{event.itemName}</span>
              <Badge tone="primary">
                {MAINTENANCE_EVENT_KIND_LABELS[
                  event.kind as MaintenanceEventKindName
                ] ?? event.kind}
              </Badge>
              <span className="text-muted-foreground">
                {event.performedOn ?? "日期未知"}
              </span>
              {event.voided ? <Badge tone="danger">已作废</Badge> : null}
            </li>
          ))}
          <li>
            <Link
              className="text-primary text-sm hover:underline"
              href={`/dashboard/vehicles/${vehicleId}/maintenance`}
            >
              查看保养计划
            </Link>
          </li>
        </ul>
      )}

      <h3 className="text-foreground mt-6 font-semibold">附件</h3>
      {section.files.length === 0 ? (
        <p className="text-muted-foreground mt-2 text-sm">没有关联附件。</p>
      ) : (
        <ul className="mt-3 space-y-1 text-sm">
          {section.files.map((file) => (
            <li key={file.attachmentId}>
              <a
                className="text-primary break-all hover:underline"
                href={`/api/attachments/${encodeURIComponent(file.attachmentId)}`}
              >
                {file.originalName}
              </a>
            </li>
          ))}
        </ul>
      )}

      {section.draftId ? (
        <p className="text-muted-foreground mt-6 text-xs">
          由维修工单提交生成。
        </p>
      ) : null}

      {infoOpen ? (
        <InfoDialog
          current={current}
          onOpenChange={setInfoOpen}
          open
          recordId={recordId}
        />
      ) : null}
      {stockLine ? (
        <StockDialog
          line={stockLine}
          onOpenChange={(open) => {
            if (!open) setStockLine(null);
          }}
          open
        />
      ) : null}
    </section>
  );
}
