"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import {
  CheckboxField,
  Field,
  TextField,
  sendJsonRequest,
} from "@/components/forms/form-controls";
import { qty, yuan } from "@/components/inventory/inventory-shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast-provider";
import {
  businessDateTimeLocalToIso,
  isoToBusinessDateTimeLocal,
} from "@/lib/business-time";
import { FIT_STATUS_LABELS, type FitStatusName } from "@/lib/inventory-types";
import {
  QUANTITY_SCALE,
  compareDecimal,
  normalizeDecimal,
} from "@/lib/inventory-math";
import {
  MAINTENANCE_EVENT_KIND_LABELS,
  type MaintenanceEventKindName,
} from "@/lib/maintenance-types";
import { getServiceItemSourceLabel } from "@/lib/service-item-labels";
import { CoverageFields } from "@/components/warranty/service-coverage-section";
import {
  WORK_ORDER_MAX_COVERAGE,
  WORK_ORDER_MAX_FILES,
  WORK_ORDER_MAX_ITEMS,
  WORK_ORDER_MAX_STOCK_LINES,
  WORK_ORDER_MAX_UPKEEP,
  WORK_ORDER_UPKEEP_KINDS,
  suggestedCashTotal,
  type WorkOrderCoverageDraft,
  type WorkOrderDraftPageDto,
  type WorkOrderItemDraft,
  type WorkOrderPayload,
  type WorkOrderStockDraft,
  type WorkOrderUpkeepKind,
} from "@/lib/work-order-types";
import { cn } from "@/lib/utils";

const SOURCES = ["SERVICE_PROVIDER", "SELF_PURCHASED", "UNKNOWN"] as const;

function nullable(value: string): string | null {
  return value.trim() === "" ? null : value;
}

function Section({
  title,
  description,
  children,
  action,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <section className="border-border bg-surface rounded-xl border p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-foreground font-semibold">{title}</h2>
          {description ? (
            <p className="text-muted-foreground mt-1 text-sm">{description}</p>
          ) : null}
        </div>
        {action}
      </div>
      <div className="mt-5 space-y-4">{children}</div>
    </section>
  );
}

function enoughStock(onHand: string, wanted: string): boolean | null {
  try {
    const value = normalizeDecimal(wanted.trim(), QUANTITY_SCALE);
    return compareDecimal(onHand, value, QUANTITY_SCALE) >= 0;
  } catch {
    return null;
  }
}

export function WorkOrderEditor({ data }: { data: WorkOrderDraftPageDto }) {
  const id = useId();
  const router = useRouter();
  const toast = useToast();
  const { vehicle, draft, options } = data;
  const editable = draft.status === "DRAFT" && vehicle.status === "ACTIVE";

  const [payload, setPayload] = useState<WorkOrderPayload>(draft.payload);
  const [revision, setRevision] = useState(draft.revision);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const partById = useMemo(
    () => new Map(options.parts.map((part) => [part.id, part])),
    [options.parts],
  );
  const ruleById = useMemo(
    () => new Map(options.rules.map((rule) => [rule.id, rule])),
    [options.rules],
  );
  const suggestion = suggestedCashTotal(payload);

  useEffect(() => {
    if (!dirty) return;
    // Ask before leaving the page with unsaved changes.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function update(patch: Partial<WorkOrderPayload>) {
    setPayload((current) => ({ ...current, ...patch }));
    setDirty(true);
  }

  function updateItem(index: number, patch: Partial<WorkOrderItemDraft>) {
    update({
      items: payload.items.map((item, i) =>
        i === index ? { ...item, ...patch } : item,
      ),
    });
  }

  function updateStock(index: number, patch: Partial<WorkOrderStockDraft>) {
    update({
      stock: payload.stock.map((line, i) =>
        i === index ? { ...line, ...patch } : line,
      ),
    });
  }

  async function save(): Promise<number | null> {
    setError(null);
    setIsPending(true);
    const result = await sendJsonRequest<{ revision: number }>(
      `/api/vehicles/${encodeURIComponent(vehicle.id)}/work-order-drafts/${encodeURIComponent(draft.id)}`,
      "PATCH",
      { revision, payload },
      "草稿暂时无法保存，请稍后重试",
    );
    setIsPending(false);
    if (!result.ok) {
      setError(result.message);
      return null;
    }
    setRevision(result.data.revision);
    setDirty(false);
    return result.data.revision;
  }

  async function submit() {
    let current: number | null = revision;
    if (dirty) current = await save();
    if (current === null) return;

    setError(null);
    setIsPending(true);
    const result = await sendJsonRequest<{ serviceRecordId: string }>(
      `/api/vehicles/${encodeURIComponent(vehicle.id)}/work-order-drafts/${encodeURIComponent(draft.id)}/submit`,
      "POST",
      { revision: current },
      "工单暂时无法提交，请稍后重试",
    );
    setIsPending(false);
    setConfirmSubmit(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    toast.success("工单已提交");
    router.push(
      `/dashboard/vehicles/${vehicle.id}/service/${result.data.serviceRecordId}`,
    );
  }

  async function discard() {
    setIsPending(true);
    const result = await sendJsonRequest(
      `/api/vehicles/${encodeURIComponent(vehicle.id)}/work-order-drafts/${encodeURIComponent(draft.id)}/discard`,
      "POST",
      { revision },
      "暂时无法放弃草稿，请稍后重试",
    );
    setIsPending(false);
    setConfirmDiscard(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    toast.success("草稿已放弃");
    router.push(`/dashboard/vehicles/${vehicle.id}/service`);
  }

  const disabled = !editable || isPending;

  return (
    <div
      className={cn(
        "mx-auto w-full max-w-4xl",
        draft.status === "DRAFT" && "pb-28",
      )}
    >
      <Link
        className={cn(buttonVariants({ variant: "ghost" }), "-ml-3")}
        href={`/dashboard/vehicles/${vehicle.id}/service`}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        返回维修与保养
      </Link>

      <header className="mt-5">
        <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
          {vehicle.name} · 维修工单
        </h1>
        <p className="text-muted-foreground mt-2 text-sm">
          草稿由 {draft.createdByName} 创建，最近由 {draft.updatedByName}{" "}
          保存。提交后成为正式记录，只能由超级管理员追加更正。
        </p>
      </header>

      {draft.status === "SUBMITTED" && draft.serviceRecordId ? (
        <div className="mt-6">
          <InlineAlert message="这份工单已经提交。" variant="success" />
          <Link
            className={cn(buttonVariants({ variant: "outline" }), "mt-3")}
            href={`/dashboard/vehicles/${vehicle.id}/service/${draft.serviceRecordId}`}
          >
            查看正式记录
          </Link>
        </div>
      ) : null}
      {draft.status === "DISCARDED" ? (
        <div className="mt-6">
          <InlineAlert message="这份草稿已放弃。" variant="error" />
        </div>
      ) : null}
      {draft.status === "DRAFT" && vehicle.status !== "ACTIVE" ? (
        <div className="mt-6">
          <InlineAlert
            message="车辆已归档，草稿只能查看或放弃。"
            variant="error"
          />
        </div>
      ) : null}

      <fieldset className="mt-6 space-y-6" disabled={disabled}>
        <Section title="基本信息">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={`${id}-type`} label="类型">
              <Select
                id={`${id}-type`}
                onChange={(event) =>
                  update({
                    type: event.target.value as WorkOrderPayload["type"],
                  })
                }
                value={payload.type}
              >
                <option value="MAINTENANCE">保养</option>
                <option value="REPAIR">维修</option>
              </Select>
            </Field>
            <TextField
              id={`${id}-title`}
              label="项目名称"
              maxLength={120}
              onChange={(value) => update({ title: value })}
              placeholder="例如：常规保养、更换制动液"
              value={payload.title}
            />
            <TextField
              id={`${id}-time`}
              label="发生时间"
              onChange={(value) => {
                if (value === "") return update({ occurredAt: null });
                try {
                  update({ occurredAt: businessDateTimeLocalToIso(value) });
                } catch {
                  // Incomplete input: keep the previous value.
                }
              }}
              type="datetime-local"
              value={
                payload.occurredAt
                  ? isoToBusinessDateTimeLocal(payload.occurredAt)
                  : ""
              }
            />
            <TextField
              id={`${id}-odometer`}
              inputMode="decimal"
              label="当前里程（公里）"
              onChange={(value) => update({ odometerKm: nullable(value) })}
              value={payload.odometerKm ?? ""}
            />
            <TextField
              id={`${id}-provider`}
              label="服务商或维修厂"
              maxLength={120}
              onChange={(value) => update({ providerName: nullable(value) })}
              value={payload.providerName ?? ""}
            />
            <TextField
              id={`${id}-location`}
              label="地点"
              maxLength={160}
              onChange={(value) => update({ locationName: nullable(value) })}
              value={payload.locationName ?? ""}
            />
            <TextField
              id={`${id}-number`}
              label="工单编号"
              maxLength={60}
              onChange={(value) => update({ orderNumber: nullable(value) })}
              value={payload.orderNumber ?? ""}
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                id={`${id}-hours`}
                inputMode="decimal"
                label="工时（小时）"
                onChange={(value) => update({ laborHours: nullable(value) })}
                value={payload.laborHours ?? ""}
              />
              <TextField
                id={`${id}-labor`}
                inputMode="decimal"
                label="工时费（元）"
                onChange={(value) => update({ laborCost: nullable(value) })}
                value={payload.laborCost ?? ""}
              />
            </div>
          </div>
          <Field id={`${id}-description`} label="维修 / 保养详情">
            <Textarea
              id={`${id}-description`}
              maxLength={5000}
              onChange={(event) =>
                update({ description: nullable(event.target.value) })
              }
              rows={3}
              value={payload.description ?? ""}
            />
          </Field>
        </Section>

        <Section
          action={
            editable ? (
              <Button
                disabled={payload.items.length >= WORK_ORDER_MAX_ITEMS}
                onClick={() =>
                  update({
                    items: [
                      ...payload.items,
                      {
                        category: "PART",
                        name: "",
                        quantity: "1",
                        unit: "个",
                        totalCost: null,
                        source: "SERVICE_PROVIDER",
                        brand: null,
                        modelNumber: null,
                        partNumber: null,
                        supplierName: null,
                        purchaseUrl: null,
                        notes: null,
                      },
                    ],
                  })
                }
                type="button"
                variant="outline"
              >
                <Plus aria-hidden="true" className="size-4" />
                添加明细
              </Button>
            ) : null
          }
          description="门店提供或这次单独购买的零件、耗材。费用计入这张工单。"
          title="零件与耗材明细"
        >
          {payload.items.length === 0 ? (
            <p className="text-muted-foreground text-sm">没有明细。</p>
          ) : null}
          {payload.items.map((item, index) => (
            <div
              className="border-border grid gap-3 rounded-lg border p-4 sm:grid-cols-6"
              key={index}
            >
              <Field id={`${id}-item-${index}-category`} label="类别">
                <Select
                  id={`${id}-item-${index}-category`}
                  onChange={(event) =>
                    updateItem(index, {
                      category: event.target
                        .value as WorkOrderItemDraft["category"],
                    })
                  }
                  value={item.category}
                >
                  <option value="PART">零件</option>
                  <option value="CONSUMABLE">耗材</option>
                </Select>
              </Field>
              <div className="sm:col-span-2">
                <TextField
                  id={`${id}-item-${index}-name`}
                  label="名称"
                  maxLength={120}
                  onChange={(value) => updateItem(index, { name: value })}
                  value={item.name}
                />
              </div>
              <TextField
                id={`${id}-item-${index}-quantity`}
                inputMode="decimal"
                label="数量"
                onChange={(value) => updateItem(index, { quantity: value })}
                value={item.quantity}
              />
              <TextField
                id={`${id}-item-${index}-unit`}
                label="单位"
                maxLength={20}
                onChange={(value) => updateItem(index, { unit: value })}
                value={item.unit}
              />
              <TextField
                id={`${id}-item-${index}-cost`}
                inputMode="decimal"
                label="费用（元）"
                onChange={(value) =>
                  updateItem(index, { totalCost: nullable(value) })
                }
                placeholder="未知可留空"
                value={item.totalCost ?? ""}
              />
              <div className="sm:col-span-2">
                <Field id={`${id}-item-${index}-source`} label="来源">
                  <Select
                    id={`${id}-item-${index}-source`}
                    onChange={(event) =>
                      updateItem(index, {
                        source: event.target
                          .value as WorkOrderItemDraft["source"],
                      })
                    }
                    value={item.source}
                  >
                    {SOURCES.map((source) => (
                      <option key={source} value={source}>
                        {getServiceItemSourceLabel(source)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <div className="sm:col-span-3">
                <TextField
                  id={`${id}-item-${index}-pn`}
                  label="零件编号"
                  maxLength={80}
                  onChange={(value) =>
                    updateItem(index, { partNumber: nullable(value) })
                  }
                  value={item.partNumber ?? ""}
                />
              </div>
              {editable ? (
                <div className="flex items-end">
                  <Button
                    aria-label={`删除明细第 ${index + 1} 行`}
                    onClick={() =>
                      update({
                        items: payload.items.filter((_, i) => i !== index),
                        coverage: payload.coverage.map((entry) =>
                          entry.itemIndex === null || entry.itemIndex < index
                            ? entry
                            : {
                                ...entry,
                                itemIndex:
                                  entry.itemIndex === index
                                    ? null
                                    : entry.itemIndex - 1,
                              },
                        ),
                      })
                    }
                    type="button"
                    variant="ghost"
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
        </Section>

        <Section
          action={
            editable ? (
              <Button
                disabled={
                  payload.stock.length >= WORK_ORDER_MAX_STOCK_LINES ||
                  options.parts.length === 0
                }
                onClick={() =>
                  update({
                    stock: [
                      ...payload.stock,
                      {
                        partId: "",
                        quantity: "1",
                        batchId: null,
                        install: false,
                        position: null,
                        notes: null,
                      },
                    ],
                  })
                }
                type="button"
                variant="outline"
              >
                <Plus aria-hidden="true" className="size-4" />
                从库存领用
              </Button>
            ) : null
          }
          description="从家里库存领用的零件。采购时已经付过钱，不计入这张工单的实付，按批次成本另计消耗。库存不足时整张工单都不会提交。"
          title="库存领用"
        >
          {options.parts.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              零件目录里还没有零件。
            </p>
          ) : payload.stock.length === 0 ? (
            <p className="text-muted-foreground text-sm">没有库存领用。</p>
          ) : null}
          {payload.stock.map((line, index) => {
            const part = partById.get(line.partId);
            const batch = part?.batches.find((b) => b.id === line.batchId);
            const available = batch?.onHand ?? part?.onHand ?? null;
            const ok =
              available === null ? null : enoughStock(available, line.quantity);
            return (
              <div
                className="border-border grid gap-3 rounded-lg border p-4 sm:grid-cols-6"
                key={index}
              >
                <div className="sm:col-span-3">
                  <Field id={`${id}-stock-${index}-part`} label="零件">
                    <Select
                      id={`${id}-stock-${index}-part`}
                      onChange={(event) =>
                        updateStock(index, {
                          partId: event.target.value,
                          batchId: null,
                        })
                      }
                      value={line.partId}
                    >
                      <option value="">请选择</option>
                      {options.parts.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.name}
                          {option.oemNumber ? ` · ${option.oemNumber}` : ""}
                          {` · 现存 ${qty(option.onHand, option.stockUnit)}`}
                          {option.fitStatus
                            ? ` · ${FIT_STATUS_LABELS[option.fitStatus as FitStatusName] ?? ""}`
                            : ""}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <TextField
                  hint={part ? `单位：${part.stockUnit}` : undefined}
                  id={`${id}-stock-${index}-quantity`}
                  inputMode="decimal"
                  label="数量"
                  onChange={(value) => updateStock(index, { quantity: value })}
                  value={line.quantity}
                />
                <div className="sm:col-span-2">
                  <Field id={`${id}-stock-${index}-batch`} label="批次">
                    <Select
                      id={`${id}-stock-${index}-batch`}
                      onChange={(event) =>
                        updateStock(index, {
                          batchId: event.target.value || null,
                        })
                      }
                      value={line.batchId ?? ""}
                    >
                      <option value="">先进先出（自动）</option>
                      {part?.batches.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <div className="flex items-center sm:col-span-2">
                  <CheckboxField
                    checked={line.install}
                    label="同时记安装"
                    onChange={(checked) =>
                      updateStock(index, { install: checked })
                    }
                  />
                </div>
                {line.install ? (
                  <div className="sm:col-span-3">
                    <TextField
                      id={`${id}-stock-${index}-position`}
                      label="安装位置"
                      maxLength={80}
                      onChange={(value) =>
                        updateStock(index, { position: nullable(value) })
                      }
                      placeholder="例如：左前"
                      value={line.position ?? ""}
                    />
                  </div>
                ) : (
                  <div className="sm:col-span-3" />
                )}
                {editable ? (
                  <div className="flex items-end">
                    <Button
                      aria-label={`删除库存领用第 ${index + 1} 行`}
                      onClick={() =>
                        update({
                          stock: payload.stock.filter((_, i) => i !== index),
                        })
                      }
                      type="button"
                      variant="ghost"
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                    </Button>
                  </div>
                ) : null}
                {line.partId && ok === false ? (
                  <p className="text-danger text-sm sm:col-span-6">
                    当前库存只有 {qty(available ?? "0", part?.stockUnit)}
                    ，不够领用。
                  </p>
                ) : null}
                {line.partId && !part ? (
                  <p className="text-danger text-sm sm:col-span-6">
                    这个零件已归档或不存在，请重新选择。
                  </p>
                ) : null}
              </div>
            );
          })}
        </Section>

        <Section
          action={
            editable ? (
              <Button
                disabled={
                  payload.upkeep.length >= WORK_ORDER_MAX_UPKEEP ||
                  options.rules.length === 0
                }
                onClick={() =>
                  update({
                    upkeep: [
                      ...payload.upkeep,
                      { ruleId: "", kind: "REPLACE", notes: null },
                    ],
                  })
                }
                type="button"
                variant="outline"
              >
                <Plus aria-hidden="true" className="size-4" />
                添加保养项目
              </Button>
            ) : null
          }
          description="这次完成了哪些保养规则。只有规则规定的动作（或更换）会重置周期，检查不会重置更换周期。日期和里程取本工单的。"
          title="完成的保养项目"
        >
          {options.rules.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              这辆车还没有启用的保养规则。
            </p>
          ) : payload.upkeep.length === 0 ? (
            <p className="text-muted-foreground text-sm">没有保养项目。</p>
          ) : null}
          {payload.upkeep.map((entry, index) => {
            const rule = ruleById.get(entry.ruleId);
            const resets =
              rule && (entry.kind === "REPLACE" || entry.kind === rule.action);
            return (
              <div
                className="border-border grid gap-3 rounded-lg border p-4 sm:grid-cols-6"
                key={index}
              >
                <div className="sm:col-span-3">
                  <Field id={`${id}-upkeep-${index}-rule`} label="保养规则">
                    <Select
                      id={`${id}-upkeep-${index}-rule`}
                      onChange={(event) => {
                        const next = ruleById.get(event.target.value);
                        update({
                          upkeep: payload.upkeep.map((item, i) =>
                            i === index
                              ? {
                                  ...item,
                                  ruleId: event.target.value,
                                  kind:
                                    next &&
                                    (
                                      WORK_ORDER_UPKEEP_KINDS as readonly string[]
                                    ).includes(next.action)
                                      ? (next.action as WorkOrderUpkeepKind)
                                      : item.kind,
                                }
                              : item,
                          ),
                        });
                      }}
                      value={entry.ruleId}
                    >
                      <option value="">请选择</option>
                      {options.rules.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.itemName}（
                          {MAINTENANCE_EVENT_KIND_LABELS[
                            option.action as MaintenanceEventKindName
                          ] ?? option.action}
                          ）
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field id={`${id}-upkeep-${index}-kind`} label="这次做了">
                    <Select
                      id={`${id}-upkeep-${index}-kind`}
                      onChange={(event) =>
                        update({
                          upkeep: payload.upkeep.map((item, i) =>
                            i === index
                              ? {
                                  ...item,
                                  kind: event.target
                                    .value as WorkOrderUpkeepKind,
                                }
                              : item,
                          ),
                        })
                      }
                      value={entry.kind}
                    >
                      {WORK_ORDER_UPKEEP_KINDS.map((kind) => (
                        <option key={kind} value={kind}>
                          {MAINTENANCE_EVENT_KIND_LABELS[kind]}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                {editable ? (
                  <div className="flex items-end">
                    <Button
                      aria-label={`删除保养项目第 ${index + 1} 项`}
                      onClick={() =>
                        update({
                          upkeep: payload.upkeep.filter((_, i) => i !== index),
                        })
                      }
                      type="button"
                      variant="ghost"
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                    </Button>
                  </div>
                ) : null}
                {rule ? (
                  <p className="text-muted-foreground text-sm sm:col-span-6">
                    {resets
                      ? "会作为这条规则的完成记录，重置周期。"
                      : "这条规则不接受这种动作，提交时会被拒绝。"}
                  </p>
                ) : null}
              </div>
            );
          })}
        </Section>

        <Section
          description="关联这辆车已上传的工单照片、发票等（在车辆资料里上传）。"
          title="附件"
        >
          {options.files.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              这辆车还没有上传附件。
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {options.files.map((file) => (
                <CheckboxField
                  checked={payload.attachmentIds.includes(file.id)}
                  key={file.id}
                  label={file.originalName}
                  onChange={(checked) => {
                    if (
                      checked &&
                      payload.attachmentIds.length >= WORK_ORDER_MAX_FILES
                    )
                      return;
                    update({
                      attachmentIds: checked
                        ? [...payload.attachmentIds, file.id]
                        : payload.attachmentIds.filter(
                            (value) => value !== file.id,
                          ),
                    });
                  }}
                />
              ))}
            </div>
          )}
        </Section>

        <Section
          action={
            editable ? (
              <Button
                disabled={payload.coverage.length >= WORK_ORDER_MAX_COVERAGE}
                onClick={() =>
                  update({
                    coverage: [
                      ...payload.coverage,
                      {
                        itemIndex: null,
                        kind: "PACKAGE",
                        packageItemId: null,
                        policyId: null,
                        claimId: null,
                        quantity: "1",
                        estimatedValue: null,
                        notes: null,
                      },
                    ],
                  })
                }
                type="button"
                variant="outline"
              >
                <Plus aria-hidden="true" className="size-4" />
                添加免费项目
              </Button>
            ) : null
          }
          description="套餐抵扣、质保免费、厂家活动或商家赠送的部分。套餐次数在提交时扣减，次数不够、已过期或超出里程会整单拒绝。"
          title="费用承担"
        >
          {payload.coverage.length === 0 ? (
            <p className="text-muted-foreground text-sm">全部为实付。</p>
          ) : null}
          {payload.coverage.map((entry, index) => {
            const updateCoverage = (patch: Partial<WorkOrderCoverageDraft>) =>
              update({
                coverage: payload.coverage.map((item, i) =>
                  i === index ? { ...item, ...patch } : item,
                ),
              });
            return (
              <div
                className="border-border space-y-3 rounded-lg border p-4"
                key={index}
              >
                <CoverageFields
                  idPrefix={`${id}-coverage-${index}`}
                  items={payload.items.map((item, i) => ({
                    key: String(i),
                    label: `明细第 ${i + 1} 行${item.name ? `：${item.name}` : ""}`,
                  }))}
                  onChange={(value) =>
                    updateCoverage({
                      itemIndex:
                        value.itemKey === "" ? null : Number(value.itemKey),
                      kind: value.kind,
                      packageItemId: nullable(value.packageItemId),
                      policyId: nullable(value.policyId),
                      claimId: nullable(value.claimId),
                      quantity: value.quantity,
                      estimatedValue: nullable(value.estimatedValue),
                      notes: nullable(value.notes),
                    })
                  }
                  options={options.coverage}
                  value={{
                    itemKey:
                      entry.itemIndex === null ? "" : String(entry.itemIndex),
                    kind: entry.kind,
                    packageItemId: entry.packageItemId ?? "",
                    policyId: entry.policyId ?? "",
                    claimId: entry.claimId ?? "",
                    quantity: entry.quantity,
                    estimatedValue: entry.estimatedValue ?? "",
                    notes: entry.notes ?? "",
                  }}
                />
                {editable ? (
                  <Button
                    aria-label={`删除费用承担第 ${index + 1} 项`}
                    onClick={() =>
                      update({
                        coverage: payload.coverage.filter(
                          (_, i) => i !== index,
                        ),
                      })
                    }
                    type="button"
                    variant="ghost"
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                    删除
                  </Button>
                ) : null}
              </div>
            );
          })}
        </Section>

        <Section
          description="只填这次真正付出去的钱（含折扣、抹零后的金额）。"
          title="费用"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              hint={
                suggestion.total === null
                  ? "填写工时费或明细费用后会给出建议值。"
                  : `建议值：工时费 + 明细费用 = ${yuan(suggestion.total)}${
                      suggestion.unknownCount > 0
                        ? `（另有 ${suggestion.unknownCount} 项费用未知）`
                        : ""
                    }`
              }
              id={`${id}-total`}
              inputMode="decimal"
              label="实付总额（元）"
              onChange={(value) => update({ totalCost: nullable(value) })}
              value={payload.totalCost ?? ""}
            />
            {editable && suggestion.total !== null ? (
              <div className="flex items-start sm:pt-7">
                <Button
                  onClick={() => update({ totalCost: suggestion.total })}
                  type="button"
                  variant="outline"
                >
                  使用建议值
                </Button>
              </div>
            ) : null}
          </div>
          <Field id={`${id}-notes`} label="备注">
            <Textarea
              id={`${id}-notes`}
              maxLength={2000}
              onChange={(event) =>
                update({ notes: nullable(event.target.value) })
              }
              rows={2}
              value={payload.notes ?? ""}
            />
          </Field>
        </Section>
      </fieldset>

      {draft.status === "DRAFT" ? (
        <div className="border-border bg-surface fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 border-t px-4 py-3 shadow-md lg:bottom-0 lg:left-[264px]">
          <div className="mx-auto flex max-w-4xl flex-col gap-2">
            {error ? <InlineAlert message={error} variant="error" /> : null}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="text-muted-foreground mr-auto text-sm">
                {dirty ? "有未保存的修改" : "已保存"}
              </span>
              {data.canDiscard ? (
                <Button
                  disabled={isPending}
                  onClick={() => setConfirmDiscard(true)}
                  type="button"
                  variant="ghost"
                >
                  放弃草稿
                </Button>
              ) : null}
              {editable ? (
                <>
                  <Button
                    disabled={isPending || !dirty}
                    onClick={() => {
                      void save().then((saved) => {
                        if (saved !== null) toast.success("草稿已保存");
                      });
                    }}
                    type="button"
                    variant="outline"
                  >
                    {isPending ? "正在保存…" : "保存草稿"}
                  </Button>
                  <Button
                    disabled={isPending}
                    onClick={() => setConfirmSubmit(true)}
                    type="button"
                  >
                    提交工单
                  </Button>
                </>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        confirmLabel="提交"
        description="提交后会一次写入维修记录、明细、库存领用、安装和保养完成记录；任何一项失败都不会写入。正式记录只能由超级管理员追加更正。"
        isPending={isPending}
        onConfirm={() => void submit()}
        onOpenChange={setConfirmSubmit}
        open={confirmSubmit}
        title="提交这张工单？"
      />
      <ConfirmDialog
        confirmLabel="放弃"
        description="放弃后草稿不能再编辑，也不会生成任何记录。"
        isPending={isPending}
        onConfirm={() => void discard()}
        onOpenChange={setConfirmDiscard}
        open={confirmDiscard}
        title="放弃这份草稿？"
        variant="danger"
      />
    </div>
  );
}
