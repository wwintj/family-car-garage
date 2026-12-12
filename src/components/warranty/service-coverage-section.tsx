"use client";

import { useId, useState } from "react";
import { Plus } from "lucide-react";

import { Badge, TextField } from "@/components/forms/form-controls";
import {
  DialogFooter,
  useKnowledgeSubmit,
} from "@/components/knowledge/knowledge-shared";
import { yuan } from "@/components/inventory/inventory-shared";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { formatBusinessDateTime } from "@/lib/business-time";
import {
  COVERAGE_KINDS,
  COVERAGE_KIND_LABELS,
  type CoverageDto,
  type CoverageKindName,
  type CoverageOptionsDto,
  type ServiceRecordCoverageDto,
} from "@/lib/warranty-types";

import { ReasonDialog, SelectField, orNull } from "./warranty-shared";

export type CoverageFormValue = {
  itemKey: string;
  kind: CoverageKindName;
  packageItemId: string;
  policyId: string;
  claimId: string;
  quantity: string;
  estimatedValue: string;
  notes: string;
};

export function emptyCoverageForm(): CoverageFormValue {
  return {
    itemKey: "",
    kind: "PACKAGE",
    packageItemId: "",
    policyId: "",
    claimId: "",
    quantity: "1",
    estimatedValue: "",
    notes: "",
  };
}

/** One coverage's fields; shared by the record page and the work order. */
export function CoverageFields({
  idPrefix,
  value,
  onChange,
  options,
  items,
}: {
  idPrefix: string;
  value: CoverageFormValue;
  onChange: (value: CoverageFormValue) => void;
  options: CoverageOptionsDto;
  items: { key: string; label: string }[];
}) {
  const set = <K extends keyof CoverageFormValue>(
    key: K,
    next: CoverageFormValue[K],
  ) => onChange({ ...value, [key]: next });
  const packageItems = options.packages.flatMap((pack) =>
    pack.items.map((item) => ({
      value: item.id,
      label: `${pack.name} · ${item.name}（剩 ${item.remaining} 次）`,
    })),
  );

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <SelectField
        id={`${idPrefix}-kind`}
        label="谁承担"
        onChange={(kind) =>
          onChange({
            ...value,
            kind,
            packageItemId: "",
            policyId: "",
            claimId: "",
            quantity: "1",
          })
        }
        options={COVERAGE_KINDS.map((kind) => ({
          value: kind,
          label: COVERAGE_KIND_LABELS[kind],
        }))}
        value={value.kind}
      />
      <SelectField
        id={`${idPrefix}-item`}
        label="对应明细"
        onChange={(itemKey) => set("itemKey", itemKey)}
        options={[
          { value: "", label: "整次维修" },
          ...items.map((item) => ({ value: item.key, label: item.label })),
        ]}
        value={value.itemKey}
      />
      {value.kind === "PACKAGE" ? (
        <>
          <SelectField
            hint={
              packageItems.length === 0
                ? "没有可用于这次维修的套餐（已过期、未开始或超出里程的不显示）。"
                : undefined
            }
            id={`${idPrefix}-package`}
            label="套餐权益"
            onChange={(id) => set("packageItemId", id)}
            options={[{ value: "", label: "请选择" }, ...packageItems]}
            value={value.packageItemId}
          />
          <TextField
            id={`${idPrefix}-qty`}
            inputMode="numeric"
            label="扣减次数"
            onChange={(quantity) => set("quantity", quantity)}
            value={value.quantity}
          />
        </>
      ) : null}
      {value.kind === "WARRANTY" ? (
        <>
          <SelectField
            id={`${idPrefix}-policy`}
            label="质保"
            onChange={(id) => set("policyId", id)}
            options={[
              { value: "", label: "不选（只关联索赔）" },
              ...options.policies.map((policy) => ({
                value: policy.id,
                label: policy.title,
              })),
            ]}
            value={value.policyId}
          />
          <SelectField
            id={`${idPrefix}-claim`}
            label="索赔（可选）"
            onChange={(id) => set("claimId", id)}
            options={[
              { value: "", label: "不关联" },
              ...options.claims.map((claim) => ({
                value: claim.id,
                label: claim.label,
              })),
            ]}
            value={value.claimId}
          />
        </>
      ) : null}
      <TextField
        hint="若自费需要多少钱，只用于统计省下的钱。"
        id={`${idPrefix}-value`}
        inputMode="decimal"
        label="原价估值（元，可选）"
        onChange={(estimatedValue) => set("estimatedValue", estimatedValue)}
        value={value.estimatedValue}
      />
      <TextField
        id={`${idPrefix}-notes`}
        label="说明（可选）"
        maxLength={300}
        onChange={(notes) => set("notes", notes)}
        value={value.notes}
      />
    </div>
  );
}

function AddCoverageDialog({
  open,
  onOpenChange,
  recordId,
  section,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recordId: string;
  section: ServiceRecordCoverageDto;
}) {
  const id = useId();
  const { error, setError, isPending, submit } = useKnowledgeSubmit();
  const [form, setForm] = useState<CoverageFormValue>(emptyCoverageForm());
  const formId = `${id}-coverage`;

  return (
    <Dialog
      className="max-w-2xl"
      description="记下这次维修里哪些是套餐、质保或赠送的。实付总额不会因此改变。"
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
      title="记录费用承担"
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          const quantity = /^\d{1,2}$/.test(form.quantity.trim())
            ? Number(form.quantity.trim())
            : 0;
          if (quantity < 1) {
            setError("扣减次数须为 1 到 99 的整数");
            return;
          }
          void submit(
            `/api/service-records/${encodeURIComponent(recordId)}/coverages`,
            "POST",
            {
              coverages: [
                {
                  serviceItemId: orNull(form.itemKey),
                  kind: form.kind,
                  packageItemId: orNull(form.packageItemId),
                  policyId: orNull(form.policyId),
                  claimId: orNull(form.claimId),
                  quantity,
                  estimatedValue: orNull(form.estimatedValue),
                  notes: orNull(form.notes),
                },
              ],
            },
            "费用承担已记录",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <CoverageFields
          idPrefix={id}
          items={section.items.map((item) => ({
            key: item.id,
            label: item.name,
          }))}
          onChange={setForm}
          options={section.options}
          value={form}
        />
      </form>
    </Dialog>
  );
}

function coverageTarget(coverage: CoverageDto): string {
  if (coverage.kind === "PACKAGE") {
    return `${coverage.packageName ?? "套餐"} · ${coverage.packageItemName ?? ""} × ${coverage.quantity}`;
  }
  if (coverage.kind === "WARRANTY") {
    return coverage.policyTitle ?? (coverage.claimId ? "索赔" : "质保");
  }
  return COVERAGE_KIND_LABELS[coverage.kind];
}

export function ServiceCoverageSection({
  recordId,
  section,
  canAdd,
}: {
  recordId: string;
  section: ServiceRecordCoverageDto;
  canAdd: boolean;
}) {
  const [adding, setAdding] = useState(0);
  const [voiding, setVoiding] = useState<CoverageDto | null>(null);

  return (
    <section
      aria-labelledby="coverage-heading"
      className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2
            className="text-foreground text-lg font-semibold"
            id="coverage-heading"
          >
            费用承担
          </h2>
          <p className="text-muted-foreground mt-1 text-sm">
            免费项目（套餐、质保、活动、赠送）与实付分开记录。
          </p>
        </div>
        {canAdd ? (
          <Button onClick={() => setAdding((n) => n + 1)} variant="outline">
            <Plus aria-hidden="true" className="size-4" />
            记录
          </Button>
        ) : null}
      </div>
      {section.paidButCovered.length > 0 ? (
        <div className="mt-4">
          <InlineAlert
            message={`这些明细标为免费但仍填了费用，请核对：${section.paidButCovered.join("、")}`}
            variant="error"
          />
        </div>
      ) : null}
      {section.coverages.length === 0 ? (
        <p className="text-muted-foreground mt-4 text-sm">
          全部为实付，没有免费项目。
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {section.coverages.map((coverage) => (
            <li
              className={`border-border rounded-lg border p-3 ${coverage.voided ? "opacity-60" : ""}`}
              key={coverage.id}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={coverage.voided ? "neutral" : "success"}>
                  {COVERAGE_KIND_LABELS[coverage.kind]}
                </Badge>
                <span className="text-foreground text-sm font-medium">
                  {coverageTarget(coverage)}
                </span>
                {coverage.voided ? <Badge tone="danger">已作废</Badge> : null}
              </div>
              <p className="text-muted-foreground mt-1 text-sm">
                {coverage.serviceItemName ?? "整次维修"}
                {coverage.estimatedValue
                  ? ` · 原价约 ${yuan(coverage.estimatedValue)}`
                  : ""}
                {coverage.notes ? ` · ${coverage.notes}` : ""}
              </p>
              <p className="text-muted-foreground mt-1 text-xs">
                {coverage.createdByName} ·{" "}
                {formatBusinessDateTime(coverage.createdAt)}
                {coverage.voidReason
                  ? ` · 作废原因：${coverage.voidReason}`
                  : ""}
              </p>
              {section.canVoid && !coverage.voided ? (
                <Button
                  className="mt-2"
                  onClick={() => setVoiding(coverage)}
                  size="sm"
                  variant="outline"
                >
                  作废
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {adding > 0 ? (
        <AddCoverageDialog
          key={adding}
          onOpenChange={(open) => {
            if (!open) setAdding(0);
          }}
          open
          recordId={recordId}
          section={section}
        />
      ) : null}
      {voiding ? (
        <ReasonDialog
          description="作废后如是套餐扣次，次数会退回。"
          onOpenChange={(open) => {
            if (!open) setVoiding(null);
          }}
          open
          success="已作废"
          title="作废这条费用承担"
          url={`/api/admin/service-coverages/${encodeURIComponent(voiding.id)}/void`}
        />
      ) : null}
    </section>
  );
}
