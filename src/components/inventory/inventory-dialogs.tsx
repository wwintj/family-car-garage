"use client";

import { useId, useState, type FormEvent } from "react";

import { Field, TextField } from "@/components/forms/form-controls";
import {
  DialogFooter,
  useKnowledgeSubmit,
} from "@/components/knowledge/knowledge-shared";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { businessToday } from "@/lib/business-date";
import {
  FIT_STATUS_LABELS,
  FIT_STATUSES,
  INSTALLATION_ACTION_LABELS,
  INSTALLATION_ACTIONS,
  OPERATION_KIND_LABELS,
  PART_CATEGORIES,
  PART_CATEGORY_LABELS,
  PART_CONDITION_LABELS,
  PART_CONDITIONS,
  PART_QUALITIES,
  PART_QUALITY_LABELS,
  type BatchDto,
  type FitStatusName,
  type InstallationActionName,
  type OperationDto,
  type PartCategoryName,
  type PartConditionName,
  type PartFieldsDto,
  type PartQualityName,
  type RecordableOperationKind,
  type VehicleOptionDto,
} from "@/lib/inventory-types";

import { newIdempotencyKey, qty } from "./inventory-shared";

const partUrl = (partId: string, path = "") =>
  `/api/parts/${encodeURIComponent(partId)}${path}`;

export function PartDialog({
  part,
  open,
  onOpenChange,
  onCreated,
}: {
  part: { id: string; fields: PartFieldsDto; isArchived: boolean } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (partId: string) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const initial = part?.fields;
  const [form, setForm] = useState({
    name: initial?.name ?? "",
    category: (initial?.category ?? "PART") as PartCategoryName,
    brand: initial?.brand ?? "",
    oemNumber: initial?.oemNumber ?? "",
    manufacturerNumber: initial?.manufacturerNumber ?? "",
    specification: initial?.specification ?? "",
    stockUnit: initial?.stockUnit ?? "个",
    quality: (initial?.quality ?? "UNKNOWN") as PartQualityName,
    lowStockThreshold: initial?.lowStockThreshold
      ? qty(initial.lowStockThreshold)
      : "",
    notes: initial?.notes ?? "",
    isArchived: part?.isArchived ?? false,
  });
  const update = <K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K],
  ) => setForm((state) => ({ ...state, [key]: value }));
  const formId = `${id}-part`;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = {
      name: form.name,
      category: form.category,
      brand: form.brand || null,
      oemNumber: form.oemNumber || null,
      manufacturerNumber: form.manufacturerNumber || null,
      specification: form.specification || null,
      stockUnit: form.stockUnit,
      quality: form.quality,
      lowStockThreshold: form.lowStockThreshold.trim() || null,
      notes: form.notes || null,
    };
    if (part) {
      void submit(
        partUrl(part.id),
        "PATCH",
        { fields, isArchived: form.isArchived },
        "零件已更新",
        () => onOpenChange(false),
      );
    } else {
      void submit<{ partId: string }>(
        "/api/parts",
        "POST",
        { fields },
        "零件已创建",
        (data) => {
          onOpenChange(false);
          onCreated?.(data.partId);
        },
      );
    }
  }

  return (
    <Dialog
      className="max-w-xl"
      description="适配不要只凭名称判断；OEM / 制造商编号便于以后比对。"
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
        />
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title={part ? "修改零件" : "新建零件"}
    >
      <form className="space-y-4" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <TextField
          id={`${id}-name`}
          label="零件名称"
          maxLength={120}
          onChange={(value) => update("name", value)}
          required
          value={form.name}
        />
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id={`${id}-category`} label="类别">
            <Select
              id={`${id}-category`}
              onChange={(event) =>
                update("category", event.target.value as PartCategoryName)
              }
              value={form.category}
            >
              {PART_CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {PART_CATEGORY_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>
          <Field id={`${id}-quality`} label="品质">
            <Select
              id={`${id}-quality`}
              onChange={(event) =>
                update("quality", event.target.value as PartQualityName)
              }
              value={form.quality}
            >
              {PART_QUALITIES.map((value) => (
                <option key={value} value={value}>
                  {PART_QUALITY_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>
          <TextField
            hint="个、升、瓶…"
            id={`${id}-unit`}
            label="库存单位"
            maxLength={20}
            onChange={(value) => update("stockUnit", value)}
            required
            value={form.stockUnit}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField
            id={`${id}-brand`}
            label="品牌（可选）"
            maxLength={80}
            onChange={(value) => update("brand", value)}
            value={form.brand}
          />
          <TextField
            id={`${id}-oem`}
            label="OEM 编号（可选）"
            maxLength={80}
            onChange={(value) => update("oemNumber", value)}
            value={form.oemNumber}
          />
          <TextField
            id={`${id}-mfr`}
            label="制造商编号（可选）"
            maxLength={80}
            onChange={(value) => update("manufacturerNumber", value)}
            value={form.manufacturerNumber}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            id={`${id}-spec`}
            label="规格（可选）"
            maxLength={300}
            onChange={(value) => update("specification", value)}
            value={form.specification}
          />
          <TextField
            hint="现存低于这个数量时列入“需要补货”"
            id={`${id}-low`}
            inputMode="decimal"
            label="低库存阈值（可选）"
            onChange={(value) => update("lowStockThreshold", value)}
            value={form.lowStockThreshold}
          />
        </div>
        <Field id={`${id}-notes`} label="备注（可选）">
          <Textarea
            id={`${id}-notes`}
            maxLength={2000}
            onChange={(event) => update("notes", event.target.value)}
            rows={2}
            value={form.notes}
          />
        </Field>
        {part ? (
          <label className="flex items-center gap-2 text-sm">
            <input
              checked={form.isArchived}
              className="accent-primary size-4"
              onChange={(event) => update("isArchived", event.target.checked)}
              type="checkbox"
            />
            归档（不再出现在目录和采购选项里，历史保留）
          </label>
        ) : null}
      </form>
    </Dialog>
  );
}

const OPERATION_HINTS: Record<RecordableOperationKind, string> = {
  ISSUE: "默认先进先出；也可以指定批次。领用到车辆时只能选有权限的车辆。",
  RETURN_FROM_USE: "把这次领用没用完的退回原批次。",
  RETURN_TO_SELLER: "退给卖家：只能从采购来的批次退，可以只退一部分。",
  SCRAP: "报废需要写原因；默认先进先出。",
  OPEN_PACKAGE: "标记这个批次已开封（只能标记一次）。",
  COUNT_ADJUST: "盘点后填实际数量，系统按差额记一笔调整（仅超管）。",
  OPENING: "没有采购单的已有库存，例如以前买的（仅超管）。",
};

export function OperationDialog({
  partId,
  kind,
  stockUnit,
  batches,
  vehicles,
  source,
  open,
  onOpenChange,
}: {
  partId: string;
  kind: RecordableOperationKind;
  stockUnit: string;
  batches: BatchDto[];
  vehicles: VehicleOptionDto[];
  source: OperationDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [key, setKey] = useState(newIdempotencyKey);
  const withStock = batches.filter((batch) => Number(batch.onHand) > 0);
  const purchased = withStock.filter((batch) => batch.purchaseId !== null);
  const [form, setForm] = useState({
    occurredOn: businessToday(),
    quantity: "",
    batchId:
      kind === "RETURN_TO_SELLER"
        ? (purchased[0]?.id ?? "")
        : kind === "OPEN_PACKAGE" || kind === "COUNT_ADJUST"
          ? (batches.find((batch) => kind !== "OPEN_PACKAGE" || !batch.openedOn)
              ?.id ?? "")
          : "",
    vehicleId: "",
    odometerKm: "",
    refundAmount: "",
    countedQuantity: "",
    unitCost: "",
    condition: "NEW" as PartConditionName,
    location: "",
    reason: "",
    notes: "",
  });
  const update = <K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K],
  ) => setForm((state) => ({ ...state, [key]: value }));
  const formId = `${id}-operation`;

  const batchOptions =
    kind === "RETURN_TO_SELLER"
      ? purchased
      : kind === "OPEN_PACKAGE"
        ? batches.filter((batch) => !batch.openedOn)
        : kind === "COUNT_ADJUST"
          ? batches
          : withStock;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const base = {
      kind,
      idempotencyKey: key,
      occurredOn: form.occurredOn,
      notes: form.notes || null,
    };
    const body =
      kind === "ISSUE"
        ? {
            ...base,
            quantity: form.quantity,
            batchId: form.batchId || null,
            vehicleId: form.vehicleId || null,
            odometerKm: form.odometerKm || null,
          }
        : kind === "RETURN_FROM_USE"
          ? { ...base, quantity: form.quantity, sourceOperationId: source?.id }
          : kind === "RETURN_TO_SELLER"
            ? {
                ...base,
                quantity: form.quantity,
                batchId: form.batchId,
                refundAmount: form.refundAmount || null,
                reason: form.reason || null,
              }
            : kind === "SCRAP"
              ? {
                  ...base,
                  quantity: form.quantity,
                  batchId: form.batchId || null,
                  reason: form.reason,
                }
              : kind === "OPEN_PACKAGE"
                ? { ...base, batchId: form.batchId }
                : kind === "COUNT_ADJUST"
                  ? {
                      ...base,
                      batchId: form.batchId,
                      countedQuantity: form.countedQuantity,
                      reason: form.reason,
                    }
                  : {
                      ...base,
                      quantity: form.quantity,
                      unitCost: form.unitCost || null,
                      condition: form.condition,
                      location: form.location || null,
                      reason: form.reason || null,
                    };

    void submit<{ message?: string }>(
      partUrl(partId, "/operations"),
      "POST",
      body,
      (data) => data.message ?? "已记录",
      () => {
        setKey(newIdempotencyKey());
        onOpenChange(false);
      },
    );
  }

  const needsQuantity = kind !== "OPEN_PACKAGE" && kind !== "COUNT_ADJUST";
  const batchLabel = (batch: BatchDto) =>
    `${batch.purchaseLabel ?? `${batch.receivedOn} · 期初`} · 现存 ${qty(batch.onHand, stockUnit)}${batch.location ? ` · ${batch.location}` : ""}`;

  return (
    <Dialog
      className="max-w-lg"
      description={OPERATION_HINTS[kind]}
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
          submitLabel="确认"
        />
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title={OPERATION_KIND_LABELS[kind]}
    >
      <form className="space-y-4" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        {kind === "RETURN_FROM_USE" && source ? (
          <p className="text-muted-foreground text-sm">
            来自 {source.occurredOn} 的领用，还可退回{" "}
            {qty(source.returnableQuantity ?? "0", stockUnit)}。
          </p>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            id={`${id}-date`}
            label="日期"
            onChange={(value) => update("occurredOn", value)}
            required
            type="date"
            value={form.occurredOn}
          />
          {needsQuantity ? (
            <TextField
              id={`${id}-qty`}
              inputMode="decimal"
              label={`数量（${stockUnit}）`}
              onChange={(value) => update("quantity", value)}
              required
              value={form.quantity}
            />
          ) : null}
          {kind === "COUNT_ADJUST" ? (
            <TextField
              id={`${id}-counted`}
              inputMode="decimal"
              label={`实际数量（${stockUnit}）`}
              onChange={(value) => update("countedQuantity", value)}
              required
              value={form.countedQuantity}
            />
          ) : null}
        </div>
        {kind !== "RETURN_FROM_USE" && kind !== "OPENING" ? (
          <Field id={`${id}-batch`} label="批次">
            <Select
              id={`${id}-batch`}
              onChange={(event) => update("batchId", event.target.value)}
              required={kind !== "ISSUE" && kind !== "SCRAP"}
              value={form.batchId}
            >
              {kind === "ISSUE" || kind === "SCRAP" ? (
                <option value="">先进先出（自动）</option>
              ) : null}
              {batchOptions.map((batch) => (
                <option key={batch.id} value={batch.id}>
                  {batchLabel(batch)}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        {kind === "ISSUE" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={`${id}-vehicle`} label="用于车辆（可选）">
              <Select
                id={`${id}-vehicle`}
                onChange={(event) => update("vehicleId", event.target.value)}
                value={form.vehicleId}
              >
                <option value="">不关联车辆</option>
                {vehicles.map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>
                    {vehicle.name}
                  </option>
                ))}
              </Select>
            </Field>
            <TextField
              id={`${id}-odo`}
              inputMode="decimal"
              label="当时里程（可选）"
              onChange={(value) => update("odometerKm", value)}
              value={form.odometerKm}
            />
          </div>
        ) : null}
        {kind === "RETURN_TO_SELLER" ? (
          <TextField
            hint="未退款或还不知道可留空"
            id={`${id}-refund`}
            inputMode="decimal"
            label="退款金额（可选）"
            onChange={(value) => update("refundAmount", value)}
            value={form.refundAmount}
          />
        ) : null}
        {kind === "OPENING" ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <TextField
              hint="不知道可留空（不会当成 0）"
              id={`${id}-cost`}
              inputMode="decimal"
              label="单位成本（可选）"
              onChange={(value) => update("unitCost", value)}
              value={form.unitCost}
            />
            <Field id={`${id}-cond`} label="新旧">
              <Select
                id={`${id}-cond`}
                onChange={(event) =>
                  update("condition", event.target.value as PartConditionName)
                }
                value={form.condition}
              >
                {PART_CONDITIONS.map((value) => (
                  <option key={value} value={value}>
                    {PART_CONDITION_LABELS[value]}
                  </option>
                ))}
              </Select>
            </Field>
            <TextField
              id={`${id}-loc`}
              label="存放位置（可选）"
              maxLength={80}
              onChange={(value) => update("location", value)}
              value={form.location}
            />
          </div>
        ) : null}
        {kind === "SCRAP" ||
        kind === "COUNT_ADJUST" ||
        kind === "RETURN_TO_SELLER" ||
        kind === "OPENING" ? (
          <TextField
            id={`${id}-reason`}
            label={
              kind === "SCRAP"
                ? "报废原因"
                : kind === "COUNT_ADJUST"
                  ? "盘点说明"
                  : "原因（可选）"
            }
            maxLength={500}
            onChange={(value) => update("reason", value)}
            required={kind === "SCRAP" || kind === "COUNT_ADJUST"}
            value={form.reason}
          />
        ) : null}
        <Field id={`${id}-notes`} label="备注（可选）">
          <Textarea
            id={`${id}-notes`}
            maxLength={1000}
            onChange={(event) => update("notes", event.target.value)}
            rows={2}
            value={form.notes}
          />
        </Field>
      </form>
    </Dialog>
  );
}

export function ReverseDialog({
  operation,
  open,
  onOpenChange,
}: {
  operation: OperationDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [key, setKey] = useState(newIdempotencyKey);
  const [reason, setReason] = useState("");
  const formId = `${id}-reverse`;

  return (
    <Dialog
      className="max-w-md"
      description="生成一笔反向流水抵消这次操作，原记录保留。会导致负库存时不能冲销。"
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
          submitLabel="冲销"
        />
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title={`冲销：${OPERATION_KIND_LABELS[operation.kind]} ${operation.occurredOn}`}
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void submit(
            `/api/admin/inventory-operations/${encodeURIComponent(operation.id)}/reverse`,
            "POST",
            { idempotencyKey: key, reason },
            "已冲销",
            () => {
              setKey(newIdempotencyKey());
              onOpenChange(false);
            },
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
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

export function FitDialog({
  partId,
  vehicles,
  open,
  onOpenChange,
}: {
  partId: string;
  vehicles: VehicleOptionDto[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [form, setForm] = useState({
    vehicleId: vehicles[0]?.id ?? "",
    status: "UNCONFIRMED" as FitStatusName,
    evidence: "",
  });
  const formId = `${id}-fit`;

  return (
    <Dialog
      className="max-w-md"
      description="“已确认”必须写依据，例如手册页码、OEM 编号比对或实车试装；不要只凭商品标题。"
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
        />
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title="记录适配"
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void submit(
            partUrl(partId, "/fits"),
            "POST",
            {
              vehicleId: form.vehicleId,
              status: form.status,
              evidence: form.evidence || null,
            },
            "适配信息已记录",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={`${id}-vehicle`} label="车辆">
            <Select
              id={`${id}-vehicle`}
              onChange={(event) =>
                setForm((state) => ({
                  ...state,
                  vehicleId: event.target.value,
                }))
              }
              required
              value={form.vehicleId}
            >
              {vehicles.map((vehicle) => (
                <option key={vehicle.id} value={vehicle.id}>
                  {vehicle.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id={`${id}-status`} label="状态">
            <Select
              id={`${id}-status`}
              onChange={(event) =>
                setForm((state) => ({
                  ...state,
                  status: event.target.value as FitStatusName,
                }))
              }
              value={form.status}
            >
              {FIT_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {FIT_STATUS_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field id={`${id}-evidence`} label="依据">
          <Textarea
            id={`${id}-evidence`}
            maxLength={500}
            onChange={(event) =>
              setForm((state) => ({ ...state, evidence: event.target.value }))
            }
            required={form.status === "CONFIRMED"}
            rows={3}
            value={form.evidence}
          />
        </Field>
      </form>
    </Dialog>
  );
}

export function InstallationDialog({
  partId,
  vehicles,
  issues,
  open,
  onOpenChange,
}: {
  partId: string;
  vehicles: VehicleOptionDto[];
  issues: OperationDto[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [form, setForm] = useState({
    vehicleId: vehicles[0]?.id ?? "",
    action: "INSTALL" as InstallationActionName,
    performedOn: businessToday(),
    odometerKm: "",
    position: "",
    operationId: "",
    notes: "",
  });
  const update = <K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K],
  ) => setForm((state) => ({ ...state, [key]: value }));
  const formId = `${id}-install`;
  const issueOptions = issues.filter(
    (issue) =>
      issue.kind === "ISSUE" &&
      !issue.reversedByOperationId &&
      issue.vehicle?.kind === "visible" &&
      issue.vehicle.id === form.vehicleId,
  );

  return (
    <Dialog
      className="max-w-lg"
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
        />
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title="记录安装 / 拆除"
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void submit(
            partUrl(partId, "/installations"),
            "POST",
            {
              vehicleId: form.vehicleId,
              action: form.action,
              performedOn: form.performedOn,
              odometerKm: form.odometerKm || null,
              position: form.position || null,
              operationId: form.operationId || null,
              notes: form.notes || null,
            },
            "已记录",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={`${id}-vehicle`} label="车辆">
            <Select
              id={`${id}-vehicle`}
              onChange={(event) => {
                update("vehicleId", event.target.value);
                update("operationId", "");
              }}
              required
              value={form.vehicleId}
            >
              {vehicles.map((vehicle) => (
                <option key={vehicle.id} value={vehicle.id}>
                  {vehicle.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id={`${id}-action`} label="动作">
            <Select
              id={`${id}-action`}
              onChange={(event) =>
                update("action", event.target.value as InstallationActionName)
              }
              value={form.action}
            >
              {INSTALLATION_ACTIONS.map((value) => (
                <option key={value} value={value}>
                  {INSTALLATION_ACTION_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>
          <TextField
            id={`${id}-date`}
            label="日期"
            onChange={(value) => update("performedOn", value)}
            required
            type="date"
            value={form.performedOn}
          />
          <TextField
            id={`${id}-odo`}
            inputMode="decimal"
            label="里程（可选）"
            onChange={(value) => update("odometerKm", value)}
            value={form.odometerKm}
          />
          <TextField
            hint="例如 左前、发动机舱"
            id={`${id}-pos`}
            label="位置（可选）"
            maxLength={80}
            onChange={(value) => update("position", value)}
            value={form.position}
          />
          <Field id={`${id}-op`} label="关联领用（可选）">
            <Select
              id={`${id}-op`}
              onChange={(event) => update("operationId", event.target.value)}
              value={form.operationId}
            >
              <option value="">不关联</option>
              {issueOptions.map((issue) => (
                <option key={issue.id} value={issue.id}>
                  {issue.occurredOn} 领用{" "}
                  {qty(issue.netQuantity.replace("-", ""))}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field id={`${id}-notes`} label="备注（可选）">
          <Textarea
            id={`${id}-notes`}
            maxLength={1000}
            onChange={(event) => update("notes", event.target.value)}
            rows={2}
            value={form.notes}
          />
        </Field>
      </form>
    </Dialog>
  );
}

export function ReasonDialog({
  title,
  description,
  url,
  success,
  submitLabel,
  open,
  onOpenChange,
}: {
  title: string;
  description: string;
  url: string;
  success: string;
  submitLabel: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [reason, setReason] = useState("");
  const formId = `${id}-reason`;

  return (
    <Dialog
      className="max-w-md"
      description={description}
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
          submitLabel={submitLabel}
        />
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title={title}
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void submit(url, "POST", { reason }, success, () =>
            onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <TextField
          id={`${id}-text`}
          label="原因"
          maxLength={500}
          onChange={setReason}
          required
          value={reason}
        />
      </form>
    </Dialog>
  );
}

export function LocationDialog({
  partId,
  batch,
  open,
  onOpenChange,
}: {
  partId: string;
  batch: BatchDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [location, setLocation] = useState(batch.location ?? "");
  const formId = `${id}-location`;

  return (
    <Dialog
      className="max-w-md"
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
        />
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title={`存放位置：${batch.receivedOn} 批次`}
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void submit(
            partUrl(partId, `/batches/${encodeURIComponent(batch.id)}`),
            "PATCH",
            { location: location || null },
            "存放位置已更新",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <TextField
          id={`${id}-text`}
          label="存放位置"
          maxLength={80}
          onChange={setLocation}
          value={location}
        />
      </form>
    </Dialog>
  );
}
