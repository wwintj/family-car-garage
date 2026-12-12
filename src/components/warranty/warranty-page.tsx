"use client";

import { useId, useState } from "react";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import Link from "next/link";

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
  CLAIM_STATUSES,
  CLAIM_STATUS_LABELS,
  CONFIRMATION_LABELS,
  WARRANTY_KINDS,
  WARRANTY_KIND_LABELS,
  type ClaimStatusName,
  type ConfirmationName,
  type ServicePackageDto,
  type WarrantyClaimDto,
  type WarrantyKindName,
  type WarrantyPageDto,
  type WarrantyPolicyDto,
} from "@/lib/warranty-types";

import {
  ReasonDialog,
  SelectField,
  TermBadge,
  TextAreaField,
  formatKm,
  orNull,
  rangeText,
  termRemainingText,
} from "./warranty-shared";

const CONFIRMATION_OPTIONS = (
  Object.keys(CONFIRMATION_LABELS) as ConfirmationName[]
).map((value) => ({ value, label: CONFIRMATION_LABELS[value] }));

function AttachmentSelect({
  id,
  value,
  onChange,
  attachments,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  attachments: WarrantyPageDto["attachments"];
}) {
  return (
    <SelectField
      hint="先在“资料”页上传合同或保修手册，再在这里选择。"
      id={id}
      label="合同附件（可选）"
      onChange={onChange}
      options={[
        { value: "", label: "不关联" },
        ...attachments.map((file) => ({ value: file.id, label: file.name })),
      ]}
      value={value}
    />
  );
}

// ---------------------------------------------------------------- policy

function PolicyDialog({
  open,
  onOpenChange,
  vehicleId,
  policy,
  attachments,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  policy: WarrantyPolicyDto | null;
  attachments: WarrantyPageDto["attachments"];
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [form, setForm] = useState({
    kind: (policy?.kind ?? "MANUFACTURER") as WarrantyKindName,
    title: policy?.title ?? "",
    provider: policy?.provider ?? "",
    contractNumber: policy?.contractNumber ?? "",
    startsOn: policy?.startsOn ?? "",
    endsOn: policy?.endsOn ?? "",
    startOdometerKm: policy?.startOdometerKm ?? "",
    endOdometerKm: policy?.endOdometerKm ?? "",
    coverage: policy?.coverage ?? "",
    exclusions: policy?.exclusions ?? "",
    confirmation: (policy?.confirmation ?? "UNCONFIRMED") as ConfirmationName,
    confirmationNote: policy?.confirmationNote ?? "",
    attachmentId: policy?.attachment?.id ?? "",
    notes: policy?.notes ?? "",
    reason: "",
  });
  const set = (key: keyof typeof form) => (value: string) =>
    setForm((state) => ({ ...state, [key]: value }));
  const formId = `${id}-policy`;
  const base = `/api/vehicles/${encodeURIComponent(vehicleId)}/warranties`;

  return (
    <Dialog
      className="max-w-2xl"
      description="日期和里程按合同原文填写。系统不会按车型年份推算质保。"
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
      title={policy ? "编辑质保" : "登记质保或延保"}
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          const fields = {
            kind: form.kind,
            title: form.title,
            provider: orNull(form.provider),
            contractNumber: orNull(form.contractNumber),
            startsOn: orNull(form.startsOn),
            endsOn: orNull(form.endsOn),
            startOdometerKm: orNull(form.startOdometerKm),
            endOdometerKm: orNull(form.endOdometerKm),
            coverage: orNull(form.coverage),
            exclusions: orNull(form.exclusions),
            confirmation: form.confirmation,
            confirmationNote: orNull(form.confirmationNote),
            attachmentId: orNull(form.attachmentId),
            notes: orNull(form.notes),
          };
          void submit(
            policy ? `${base}/${encodeURIComponent(policy.id)}` : base,
            policy ? "PATCH" : "POST",
            policy ? { fields, reason: form.reason } : { fields },
            policy ? "质保已更新" : "质保已登记",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            id={`${id}-kind`}
            label="种类"
            onChange={(value) => setForm((s) => ({ ...s, kind: value }))}
            options={WARRANTY_KINDS.map((value) => ({
              value,
              label: WARRANTY_KIND_LABELS[value],
            }))}
            value={form.kind}
          />
          <TextField
            id={`${id}-title`}
            label="名称"
            maxLength={120}
            onChange={set("title")}
            placeholder="例如：整车 3 年质保"
            required
            value={form.title}
          />
          <TextField
            id={`${id}-provider`}
            label="提供方（可选）"
            maxLength={120}
            onChange={set("provider")}
            value={form.provider}
          />
          <TextField
            id={`${id}-contract`}
            label="合同编号（可选）"
            maxLength={60}
            onChange={set("contractNumber")}
            value={form.contractNumber}
          />
          <TextField
            id={`${id}-starts`}
            label="开始日期"
            onChange={set("startsOn")}
            type="date"
            value={form.startsOn}
          />
          <TextField
            id={`${id}-ends`}
            label="结束日期"
            onChange={set("endsOn")}
            type="date"
            value={form.endsOn}
          />
          <TextField
            id={`${id}-startkm`}
            inputMode="decimal"
            label="开始里程（表显，可选）"
            onChange={set("startOdometerKm")}
            value={form.startOdometerKm}
          />
          <TextField
            hint="表显里程超过这个数即失效，例如 100000。"
            id={`${id}-endkm`}
            inputMode="decimal"
            label="截止里程（表显，可选）"
            onChange={set("endOdometerKm")}
            value={form.endOdometerKm}
          />
        </div>
        <TextAreaField
          id={`${id}-coverage`}
          label="保修范围（可选）"
          maxLength={5000}
          onChange={set("coverage")}
          value={form.coverage}
        />
        <TextAreaField
          id={`${id}-exclusions`}
          label="除外条款（可选）"
          maxLength={5000}
          onChange={set("exclusions")}
          value={form.exclusions}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            id={`${id}-confirm`}
            label="确认状态"
            onChange={(value) =>
              setForm((s) => ({ ...s, confirmation: value }))
            }
            options={CONFIRMATION_OPTIONS}
            value={form.confirmation}
          />
          <TextField
            hint="已核对合同时必填，例如“合同第 3 页”。"
            id={`${id}-confirm-note`}
            label="依据"
            maxLength={300}
            onChange={set("confirmationNote")}
            value={form.confirmationNote}
          />
        </div>
        <AttachmentSelect
          attachments={attachments}
          id={`${id}-file`}
          onChange={set("attachmentId")}
          value={form.attachmentId}
        />
        <TextAreaField
          id={`${id}-notes`}
          label="备注（可选）"
          maxLength={2000}
          onChange={set("notes")}
          value={form.notes}
        />
        {policy ? (
          <TextField
            id={`${id}-reason`}
            label="修改原因"
            maxLength={500}
            onChange={set("reason")}
            required
            value={form.reason}
          />
        ) : null}
      </form>
    </Dialog>
  );
}

// --------------------------------------------------------------- package

function PackageDialog({
  open,
  onOpenChange,
  vehicleId,
  pack,
  attachments,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  pack: ServicePackageDto | null;
  attachments: WarrantyPageDto["attachments"];
}) {
  const id = useId();
  const { error, setError, isPending, submit } = useKnowledgeSubmit();
  const [form, setForm] = useState({
    name: pack?.name ?? "",
    provider: pack?.provider ?? "",
    purchasedOn: pack?.purchasedOn ?? "",
    pricePaid: pack?.pricePaid ?? "",
    validFrom: pack?.validFrom ?? "",
    validUntil: pack?.validUntil ?? "",
    mileageLimitKm: pack?.mileageLimitKm ?? "",
    confirmation: (pack?.confirmation ?? "UNCONFIRMED") as ConfirmationName,
    attachmentId: pack?.attachment?.id ?? "",
    notes: pack?.notes ?? "",
    reason: "",
  });
  const [items, setItems] = useState([{ name: "", quantity: "1" }]);
  const set = (key: keyof typeof form) => (value: string) =>
    setForm((state) => ({ ...state, [key]: value }));
  const formId = `${id}-package`;
  const base = `/api/vehicles/${encodeURIComponent(vehicleId)}/service-packages`;

  return (
    <Dialog
      className="max-w-2xl"
      description={
        pack
          ? "权益和次数登记后不能修改；登记错了请作废后重新登记。"
          : "每项权益写清次数，例如“机油保养 4 次”。"
      }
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
      title={pack ? "编辑套餐" : "登记保养套餐"}
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          const fields = {
            name: form.name,
            provider: orNull(form.provider),
            purchasedOn: orNull(form.purchasedOn),
            pricePaid: orNull(form.pricePaid),
            validFrom: orNull(form.validFrom),
            validUntil: orNull(form.validUntil),
            mileageLimitKm: orNull(form.mileageLimitKm),
            confirmation: form.confirmation,
            attachmentId: orNull(form.attachmentId),
            notes: orNull(form.notes),
          };
          if (pack) {
            void submit(
              `${base}/${encodeURIComponent(pack.id)}`,
              "PATCH",
              { fields, reason: form.reason },
              "套餐已更新",
              () => onOpenChange(false),
            );
            return;
          }
          const parsedItems = items.map((item) => ({
            name: item.name.trim(),
            quantity: /^\d{1,3}$/.test(item.quantity.trim())
              ? Number(item.quantity.trim())
              : 0,
          }));
          if (parsedItems.some((item) => item.quantity < 1)) {
            setError("每项权益的次数须为 1 到 999 的整数");
            return;
          }
          void submit(
            base,
            "POST",
            { fields, items: parsedItems },
            "套餐已登记",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            id={`${id}-name`}
            label="套餐名称"
            maxLength={120}
            onChange={set("name")}
            required
            value={form.name}
          />
          <TextField
            id={`${id}-provider`}
            label="提供方（可选）"
            maxLength={120}
            onChange={set("provider")}
            value={form.provider}
          />
          <TextField
            id={`${id}-bought`}
            label="购买日期（可选）"
            onChange={set("purchasedOn")}
            type="date"
            value={form.purchasedOn}
          />
          <TextField
            id={`${id}-price`}
            inputMode="decimal"
            label="实付金额（元，可选）"
            onChange={set("pricePaid")}
            value={form.pricePaid}
          />
          <TextField
            id={`${id}-from`}
            label="有效期开始"
            onChange={set("validFrom")}
            type="date"
            value={form.validFrom}
          />
          <TextField
            id={`${id}-until`}
            label="有效期结束"
            onChange={set("validUntil")}
            type="date"
            value={form.validUntil}
          />
          <TextField
            hint="表显里程超过这个数后不能再用。"
            id={`${id}-km`}
            inputMode="decimal"
            label="里程上限（里程表读数，如 60000，可选）"
            onChange={set("mileageLimitKm")}
            value={form.mileageLimitKm}
          />
          <SelectField
            id={`${id}-confirm`}
            label="确认状态"
            onChange={(value) =>
              setForm((s) => ({ ...s, confirmation: value }))
            }
            options={CONFIRMATION_OPTIONS}
            value={form.confirmation}
          />
        </div>
        {pack ? null : (
          <fieldset className="space-y-3">
            <legend className="text-foreground text-sm font-medium">
              权益与次数
            </legend>
            {items.map((item, index) => (
              <div className="flex items-end gap-2" key={index}>
                <div className="flex-1">
                  <TextField
                    id={`${id}-item-${index}`}
                    label={`权益 ${index + 1}`}
                    maxLength={80}
                    onChange={(value) =>
                      setItems((rows) =>
                        rows.map((row, i) =>
                          i === index ? { ...row, name: value } : row,
                        ),
                      )
                    }
                    placeholder="例如：机油保养"
                    required
                    value={item.name}
                  />
                </div>
                <div className="w-24">
                  <TextField
                    id={`${id}-qty-${index}`}
                    inputMode="numeric"
                    label="次数"
                    onChange={(value) =>
                      setItems((rows) =>
                        rows.map((row, i) =>
                          i === index ? { ...row, quantity: value } : row,
                        ),
                      )
                    }
                    required
                    value={item.quantity}
                  />
                </div>
                <Button
                  aria-label={`删除权益 ${index + 1}`}
                  disabled={items.length === 1}
                  onClick={() =>
                    setItems((rows) => rows.filter((_, i) => i !== index))
                  }
                  size="icon"
                  type="button"
                  variant="outline"
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                </Button>
              </div>
            ))}
            <Button
              disabled={items.length >= 20}
              onClick={() =>
                setItems((rows) => [...rows, { name: "", quantity: "1" }])
              }
              type="button"
              variant="outline"
            >
              <Plus aria-hidden="true" className="size-4" />
              添加权益
            </Button>
          </fieldset>
        )}
        <AttachmentSelect
          attachments={attachments}
          id={`${id}-file`}
          onChange={set("attachmentId")}
          value={form.attachmentId}
        />
        <TextAreaField
          id={`${id}-notes`}
          label="备注（可选）"
          maxLength={2000}
          onChange={set("notes")}
          value={form.notes}
        />
        {pack ? (
          <TextField
            id={`${id}-reason`}
            label="修改原因"
            maxLength={500}
            onChange={set("reason")}
            required
            value={form.reason}
          />
        ) : null}
      </form>
    </Dialog>
  );
}

// ----------------------------------------------------------------- claim

function ClaimDialog({
  open,
  onOpenChange,
  data,
  claim,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: WarrantyPageDto;
  claim: WarrantyClaimDto | null;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [form, setForm] = useState({
    policyId: claim?.policyId ?? "",
    serviceRecordId: claim?.serviceRecordId ?? "",
    reportedOn: claim?.reportedOn ?? data.today,
    issue: claim?.issue ?? "",
    status: (claim?.status ?? "REPORTED") as ClaimStatusName,
    approvedAmount: claim?.approvedAmount ?? "",
    ownerPaid: claim?.ownerPaid ?? "",
    notes: claim?.notes ?? "",
  });
  const set = (key: keyof typeof form) => (value: string) =>
    setForm((state) => ({ ...state, [key]: value }));
  const formId = `${id}-claim`;
  const base = `/api/vehicles/${encodeURIComponent(data.vehicle.id)}/warranty-claims`;

  return (
    <Dialog
      className="max-w-xl"
      description="每次修改状态都会保留历史。"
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
      title={claim ? "更新索赔" : "登记质保索赔"}
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          const common = {
            reportedOn: form.reportedOn,
            issue: form.issue,
            status: form.status,
            approvedAmount: orNull(form.approvedAmount),
            ownerPaid: orNull(form.ownerPaid),
            notes: orNull(form.notes),
          };
          void submit(
            claim ? `${base}/${encodeURIComponent(claim.id)}` : base,
            claim ? "PATCH" : "POST",
            claim
              ? common
              : {
                  ...common,
                  policyId: orNull(form.policyId),
                  serviceRecordId: orNull(form.serviceRecordId),
                },
            claim ? "索赔已更新" : "索赔已登记",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        {claim ? null : (
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              id={`${id}-policy`}
              label="依据的质保（可选）"
              onChange={set("policyId")}
              options={[
                { value: "", label: "不关联" },
                ...data.policies
                  .filter((policy) => !policy.isVoided)
                  .map((policy) => ({ value: policy.id, label: policy.title })),
              ]}
              value={form.policyId}
            />
            <SelectField
              id={`${id}-record`}
              label="对应维修记录（可选）"
              onChange={set("serviceRecordId")}
              options={[
                { value: "", label: "不关联" },
                ...data.serviceRecords.map((record) => ({
                  value: record.id,
                  label: record.label,
                })),
              ]}
              value={form.serviceRecordId}
            />
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            id={`${id}-date`}
            label="报修日期"
            onChange={set("reportedOn")}
            required
            type="date"
            value={form.reportedOn}
          />
          <SelectField
            id={`${id}-status`}
            label="状态"
            onChange={(value) => setForm((s) => ({ ...s, status: value }))}
            options={CLAIM_STATUSES.map((value) => ({
              value,
              label: CLAIM_STATUS_LABELS[value],
            }))}
            value={form.status}
          />
        </div>
        <TextField
          id={`${id}-issue`}
          label="问题描述"
          maxLength={500}
          onChange={set("issue")}
          required
          value={form.issue}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            id={`${id}-approved`}
            inputMode="decimal"
            label="厂家承担（元，可选）"
            onChange={set("approvedAmount")}
            value={form.approvedAmount}
          />
          <TextField
            id={`${id}-paid`}
            inputMode="decimal"
            label="自付（元，可选）"
            onChange={set("ownerPaid")}
            value={form.ownerPaid}
          />
        </div>
        <TextAreaField
          id={`${id}-notes`}
          label="备注（可选）"
          maxLength={2000}
          onChange={set("notes")}
          value={form.notes}
        />
      </form>
    </Dialog>
  );
}

// ------------------------------------------------------------------ page

type Dialogs =
  | { kind: "policy"; policy: WarrantyPolicyDto | null }
  | { kind: "package"; pack: ServicePackageDto | null }
  | { kind: "claim"; claim: WarrantyClaimDto | null }
  | { kind: "void-policy"; policy: WarrantyPolicyDto }
  | { kind: "void-package"; pack: ServicePackageDto }
  | null;

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex gap-2 text-sm">
      <dt className="text-muted-foreground w-24 shrink-0">{label}</dt>
      <dd className="text-foreground min-w-0 break-words">{value}</dd>
    </div>
  );
}

export function WarrantyPage({ data }: { data: WarrantyPageDto }) {
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [dialogKey, setDialogKey] = useState(0);
  const vehicleHref = `/dashboard/vehicles/${encodeURIComponent(data.vehicle.id)}`;
  const active = data.vehicle.status === "ACTIVE";
  const open = (next: Exclude<Dialogs, null>) => {
    setDialogKey((key) => key + 1);
    setDialog(next);
  };
  const close = (isOpen: boolean) => {
    if (!isOpen) setDialog(null);
  };

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Link
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        href={vehicleHref}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {data.vehicle.name}
      </Link>
      <header className="mt-3">
        <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
          质保与套餐
        </h1>
        <p className="text-muted-foreground mt-2">
          今天 {data.today}，当前里程{" "}
          {data.currentKm ? formatKm(data.currentKm) : "未知（只按日期判断）"}。
          到期判断只看合同上的日期和里程，60 天或 2000 公里内显示“即将到期”。
        </p>
      </header>

      <section aria-labelledby="policies-heading" className="mt-8">
        <div className="flex items-center justify-between gap-4">
          <h2
            className="text-foreground text-lg font-semibold"
            id="policies-heading"
          >
            质保与延保（{data.policies.length}）
          </h2>
          {data.canManage && active ? (
            <Button
              onClick={() => open({ kind: "policy", policy: null })}
              variant="outline"
            >
              <Plus aria-hidden="true" className="size-4" />
              登记质保
            </Button>
          ) : null}
        </div>
        {data.policies.length === 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">
            还没有登记质保。
            {data.canManage ? "" : "质保和套餐由超级管理员登记。"}
          </p>
        ) : (
          <ul className="mt-4 space-y-4">
            {data.policies.map((policy) => (
              <li
                className="border-border bg-surface rounded-xl border p-5 shadow-sm"
                key={policy.id}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-foreground font-semibold">
                      {policy.title}
                    </p>
                    <p className="text-muted-foreground text-sm">
                      {WARRANTY_KIND_LABELS[policy.kind]}
                      {policy.provider ? ` · ${policy.provider}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <TermBadge state={policy.status.state} />
                    <Badge
                      tone={
                        policy.confirmation === "CONFIRMED"
                          ? "success"
                          : "neutral"
                      }
                    >
                      {CONFIRMATION_LABELS[policy.confirmation]}
                    </Badge>
                  </div>
                </div>
                <dl className="mt-4 space-y-1.5">
                  <Row
                    label="日期"
                    value={rangeText(policy.startsOn, policy.endsOn)}
                  />
                  <Row
                    label="里程"
                    value={
                      policy.startOdometerKm || policy.endOdometerKm
                        ? `${formatKm(policy.startOdometerKm)} 至 ${formatKm(policy.endOdometerKm)}`
                        : "未填"
                    }
                  />
                  {termRemainingText(policy.status) ? (
                    <Row
                      label="剩余"
                      value={termRemainingText(policy.status)}
                    />
                  ) : null}
                  {policy.contractNumber ? (
                    <Row label="合同编号" value={policy.contractNumber} />
                  ) : null}
                  {policy.confirmationNote ? (
                    <Row label="依据" value={policy.confirmationNote} />
                  ) : null}
                  {policy.attachment ? (
                    <Row
                      label="合同"
                      value={
                        <a
                          className="text-primary underline-offset-2 hover:underline"
                          href={`/api/attachments/${encodeURIComponent(policy.attachment.id)}`}
                        >
                          {policy.attachment.name}
                        </a>
                      }
                    />
                  ) : null}
                </dl>
                {policy.coverage || policy.exclusions ? (
                  <details className="mt-3 text-sm">
                    <summary className="text-primary cursor-pointer">
                      保修范围与除外条款
                    </summary>
                    {policy.coverage ? (
                      <p className="text-foreground mt-2 whitespace-pre-wrap">
                        <span className="font-medium">范围：</span>
                        {policy.coverage}
                      </p>
                    ) : null}
                    {policy.exclusions ? (
                      <p className="text-foreground mt-2 whitespace-pre-wrap">
                        <span className="font-medium">除外：</span>
                        {policy.exclusions}
                      </p>
                    ) : null}
                  </details>
                ) : null}
                {policy.history.length > 1 ? (
                  <details className="mt-3 text-sm">
                    <summary className="text-muted-foreground cursor-pointer">
                      修改历史（{policy.history.length} 个版本）
                    </summary>
                    <ul className="mt-2 space-y-1">
                      {policy.history.map((version) => (
                        <li
                          className="text-muted-foreground"
                          key={version.versionNumber}
                        >
                          v{version.versionNumber} ·{" "}
                          {formatBusinessDateTime(version.createdAt)} ·{" "}
                          {version.createdByName}
                          {version.reason ? ` · ${version.reason}` : ""}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
                {data.canManage && !policy.isVoided ? (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      onClick={() => open({ kind: "policy", policy })}
                      size="sm"
                      variant="outline"
                    >
                      编辑
                    </Button>
                    <Button
                      onClick={() => open({ kind: "void-policy", policy })}
                      size="sm"
                      variant="outline"
                    >
                      作废
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="packages-heading" className="mt-10">
        <div className="flex items-center justify-between gap-4">
          <h2
            className="text-foreground text-lg font-semibold"
            id="packages-heading"
          >
            保养套餐（{data.packages.length}）
          </h2>
          {data.canManage && active ? (
            <Button
              onClick={() => open({ kind: "package", pack: null })}
              variant="outline"
            >
              <Plus aria-hidden="true" className="size-4" />
              登记套餐
            </Button>
          ) : null}
        </div>
        {data.packages.length === 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">还没有登记套餐。</p>
        ) : (
          <ul className="mt-4 space-y-4">
            {data.packages.map((pack) => (
              <li
                className="border-border bg-surface rounded-xl border p-5 shadow-sm"
                key={pack.id}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-foreground font-semibold">{pack.name}</p>
                    <p className="text-muted-foreground text-sm">
                      {pack.provider ?? "提供方未填"}
                      {pack.pricePaid ? ` · 实付 ${yuan(pack.pricePaid)}` : ""}
                      {pack.purchasedOn ? ` · ${pack.purchasedOn} 购买` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <TermBadge state={pack.status.state} />
                    <Badge
                      tone={
                        pack.confirmation === "CONFIRMED"
                          ? "success"
                          : "neutral"
                      }
                    >
                      {CONFIRMATION_LABELS[pack.confirmation]}
                    </Badge>
                  </div>
                </div>
                <dl className="mt-4 space-y-1.5">
                  <Row
                    label="有效期"
                    value={rangeText(pack.validFrom, pack.validUntil)}
                  />
                  <Row label="里程上限" value={formatKm(pack.mileageLimitKm)} />
                  {termRemainingText(pack.status) ? (
                    <Row label="剩余" value={termRemainingText(pack.status)} />
                  ) : null}
                </dl>
                <table className="mt-4 w-full text-sm">
                  <thead>
                    <tr className="text-muted-foreground text-left">
                      <th className="py-1 font-normal">权益</th>
                      <th className="py-1 text-right font-normal">总次数</th>
                      <th className="py-1 text-right font-normal">已用</th>
                      <th className="py-1 text-right font-normal">剩余</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pack.items.map((item) => (
                      <tr className="border-border border-t" key={item.id}>
                        <td className="text-foreground py-1.5">{item.name}</td>
                        <td className="py-1.5 text-right">{item.quantity}</td>
                        <td className="py-1.5 text-right">{item.used}</td>
                        <td
                          className={`py-1.5 text-right font-medium ${item.remaining === 0 ? "text-muted-foreground" : "text-foreground"}`}
                        >
                          {item.remaining}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {data.canManage && !pack.isVoided ? (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      onClick={() => open({ kind: "package", pack })}
                      size="sm"
                      variant="outline"
                    >
                      编辑
                    </Button>
                    <Button
                      onClick={() => open({ kind: "void-package", pack })}
                      size="sm"
                      variant="outline"
                    >
                      作废
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <p className="text-muted-foreground mt-3 text-sm">
          套餐次数在维修记录或工单的“费用承担”里扣减。
        </p>
      </section>

      <section aria-labelledby="claims-heading" className="mt-10">
        <div className="flex items-center justify-between gap-4">
          <h2
            className="text-foreground text-lg font-semibold"
            id="claims-heading"
          >
            质保索赔（{data.claims.length}）
          </h2>
          {active ? (
            <Button
              onClick={() => open({ kind: "claim", claim: null })}
              variant="outline"
            >
              <Plus aria-hidden="true" className="size-4" />
              登记索赔
            </Button>
          ) : null}
        </div>
        {data.claims.length === 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">没有索赔记录。</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {data.claims.map((claim) => (
              <li
                className="border-border bg-surface rounded-xl border p-4 shadow-sm"
                key={claim.id}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-foreground font-medium break-words">
                      {claim.issue}
                    </p>
                    <p className="text-muted-foreground text-sm">
                      {claim.reportedOn} 报修
                      {claim.policyTitle ? ` · ${claim.policyTitle}` : ""}
                    </p>
                    {claim.serviceRecordId ? (
                      <Link
                        className="text-primary text-sm underline-offset-2 hover:underline"
                        href={`${vehicleHref}/service/${encodeURIComponent(claim.serviceRecordId)}`}
                      >
                        {claim.serviceRecordTitle}
                      </Link>
                    ) : null}
                  </div>
                  <Badge
                    tone={
                      claim.status === "APPROVED"
                        ? "success"
                        : claim.status === "REJECTED"
                          ? "danger"
                          : "neutral"
                    }
                  >
                    {CLAIM_STATUS_LABELS[claim.status]}
                  </Badge>
                </div>
                <p className="text-muted-foreground mt-2 text-sm">
                  厂家承担 {yuan(claim.approvedAmount)} · 自付{" "}
                  {yuan(claim.ownerPaid)}
                </p>
                <div className="mt-3">
                  <Button
                    onClick={() => open({ kind: "claim", claim })}
                    size="sm"
                    variant="outline"
                  >
                    更新状态
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {dialog?.kind === "policy" ? (
        <PolicyDialog
          attachments={data.attachments}
          key={dialogKey}
          onOpenChange={close}
          open
          policy={dialog.policy}
          vehicleId={data.vehicle.id}
        />
      ) : null}
      {dialog?.kind === "package" ? (
        <PackageDialog
          attachments={data.attachments}
          key={dialogKey}
          onOpenChange={close}
          open
          pack={dialog.pack}
          vehicleId={data.vehicle.id}
        />
      ) : null}
      {dialog?.kind === "claim" ? (
        <ClaimDialog
          claim={dialog.claim}
          data={data}
          key={dialogKey}
          onOpenChange={close}
          open
        />
      ) : null}
      {dialog?.kind === "void-policy" ? (
        <ReasonDialog
          description="作废后保留全部历史，到期提醒不再显示。"
          key={dialogKey}
          onOpenChange={close}
          open
          success="质保已作废"
          title={`作废“${dialog.policy.title}”`}
          url={`/api/vehicles/${encodeURIComponent(data.vehicle.id)}/warranties/${encodeURIComponent(dialog.policy.id)}/void`}
        />
      ) : null}
      {dialog?.kind === "void-package" ? (
        <ReasonDialog
          description="作废后不能再扣次，已扣的记录保留。"
          key={dialogKey}
          onOpenChange={close}
          open
          success="套餐已作废"
          title={`作废“${dialog.pack.name}”`}
          url={`/api/vehicles/${encodeURIComponent(data.vehicle.id)}/service-packages/${encodeURIComponent(dialog.pack.id)}/void`}
        />
      ) : null}
    </div>
  );
}
