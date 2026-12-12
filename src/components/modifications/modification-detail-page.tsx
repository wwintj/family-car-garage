"use client";

import { useId, useState } from "react";
import {
  ArrowLeft,
  Link2,
  Pencil,
  Plus,
  Settings2,
  Trash2,
} from "lucide-react";
import Link from "next/link";

import { Badge, TextField } from "@/components/forms/form-controls";
import {
  DialogFooter,
  useKnowledgeSubmit,
} from "@/components/knowledge/knowledge-shared";
import { ProductLink, yuan } from "@/components/inventory/inventory-shared";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import {
  ReasonDialog,
  SelectField,
  orNull,
} from "@/components/warranty/warranty-shared";
import { formatBusinessDateTime } from "@/lib/business-time";
import {
  MANUAL_LINK_KINDS,
  MODIFICATION_IMPACT_LABELS,
  MODIFICATION_LINK_LABELS,
  MODIFICATION_STATUS_LABELS,
  type ManualLinkKind,
  type ModificationDetailDto,
  type ModificationImpactName,
} from "@/lib/modification-types";

import { ModificationDialog } from "./modification-form";

function impactTone(value: ModificationImpactName) {
  return value === "NO_IMPACT"
    ? "success"
    : value === "AFFECTED"
      ? "danger"
      : "neutral";
}

function LinkDialog({
  open,
  onOpenChange,
  data,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: ModificationDetailDto;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [kind, setKind] = useState<ManualLinkKind>("SERVICE_RECORD");
  const [targetId, setTargetId] = useState("");
  const [note, setNote] = useState("");
  const formId = `${id}-link`;
  const choices =
    kind === "SERVICE_RECORD"
      ? data.options.serviceRecords
      : kind === "INSTALLATION"
        ? data.options.installations
        : kind === "MAINTENANCE_RULE"
          ? data.options.rules
          : data.options.attachments;

  return (
    <Dialog
      className="max-w-lg"
      description="关联这辆车已有的施工记录、零件安装、照片或改装件的保养规则。"
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
          submitLabel="关联"
        />
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title="添加关联"
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void submit(
            `/api/vehicles/${encodeURIComponent(data.vehicle.id)}/modifications/${encodeURIComponent(data.id)}/links`,
            "POST",
            { kind, targetId, note: orNull(note) },
            "已关联",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <SelectField
          id={`${id}-kind`}
          label="类型"
          onChange={(value) => {
            setKind(value);
            setTargetId("");
          }}
          options={MANUAL_LINK_KINDS.map((value) => ({
            value,
            label: MODIFICATION_LINK_LABELS[value],
          }))}
          value={kind}
        />
        <SelectField
          hint={
            choices.length === 0
              ? "这辆车还没有这类记录。照片请先在“资料”页上传。"
              : kind === "PHOTO_BEFORE" || kind === "PHOTO_AFTER"
                ? "照片只能选图片附件。"
                : undefined
          }
          id={`${id}-target`}
          label="对象"
          onChange={setTargetId}
          options={[
            { value: "", label: "请选择" },
            ...choices.map((choice) => ({
              value: choice.id,
              label: choice.label,
            })),
          ]}
          value={targetId}
        />
        <TextField
          id={`${id}-note`}
          label="说明（可选）"
          maxLength={300}
          onChange={setNote}
          value={note}
        />
      </form>
    </Dialog>
  );
}

type ChangeRow = {
  key: string;
  value: string;
  unit: string;
  originalValue: string;
  originalUnit: string;
};

function ConfigDialog({
  open,
  onOpenChange,
  data,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: ModificationDetailDto;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const specs = data.options.specKeys;
  const specByKey = new Map(specs.map((spec) => [spec.key, spec]));
  const [rows, setRows] = useState<ChangeRow[]>([
    { key: "", value: "", unit: "", originalValue: "", originalUnit: "" },
  ]);
  const [confirmation, setConfirmation] = useState<"CONFIRMED" | "UNCONFIRMED">(
    "UNCONFIRMED",
  );
  const [reason, setReason] = useState("");
  const formId = `${id}-config`;
  const setRow = (index: number, patch: Partial<ChangeRow>) =>
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );

  return (
    <Dialog
      className="max-w-2xl"
      description="只改“当前配置”。原厂参数不会被覆盖；如果原厂值从没记录过，可以在这里一并补录。要恢复原厂，就把当前值填成原厂值。"
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
          submitLabel="更新当前配置"
        />
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title="更新当前配置"
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void submit(
            `/api/vehicles/${encodeURIComponent(data.vehicle.id)}/modifications/${encodeURIComponent(data.id)}/config`,
            "POST",
            {
              changes: rows.map((row) => ({
                key: row.key,
                value: row.value,
                unit: orNull(row.unit),
                originalValue: orNull(row.originalValue),
                originalUnit: orNull(row.originalUnit),
              })),
              confirmation,
              reason,
            },
            "当前配置已更新",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        {rows.map((row, index) => {
          const spec = specByKey.get(row.key);
          const unitOptions = spec?.units ?? [];
          return (
            <div
              className="border-border grid gap-3 rounded-lg border p-3 sm:grid-cols-2"
              key={index}
            >
              <div className="sm:col-span-2">
                <SelectField
                  id={`${id}-r${index}-key`}
                  label="参数"
                  onChange={(key) => {
                    const next = specByKey.get(key);
                    setRow(index, {
                      key,
                      value: next?.current ?? "",
                      unit: next?.currentUnit ?? next?.units[0] ?? "",
                      originalValue: "",
                      originalUnit: next?.units[0] ?? "",
                    });
                  }}
                  options={[
                    { value: "", label: "请选择" },
                    ...specs.map((s) => ({
                      value: s.key,
                      label: `${s.label}（原厂 ${s.original ?? "未记录"}${s.originalUnit ? ` ${s.originalUnit}` : ""} / 当前 ${s.current ?? "未记录"}${s.currentUnit ? ` ${s.currentUnit}` : ""}）`,
                    })),
                  ]}
                  value={row.key}
                />
              </div>
              <TextField
                id={`${id}-r${index}-value`}
                label="新的当前值"
                maxLength={500}
                onChange={(value) => setRow(index, { value })}
                required
                value={row.value}
              />
              {unitOptions.length > 0 ? (
                <SelectField
                  id={`${id}-r${index}-unit`}
                  label="单位"
                  onChange={(unit) => setRow(index, { unit })}
                  options={unitOptions.map((u) => ({ value: u, label: u }))}
                  value={row.unit}
                />
              ) : (
                <div />
              )}
              {spec && spec.original ? (
                <div className="flex items-end sm:col-span-2">
                  <Button
                    onClick={() =>
                      setRow(index, {
                        value: spec.original ?? "",
                        unit: spec.originalUnit ?? "",
                      })
                    }
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    填入原厂值（恢复原厂）
                  </Button>
                </div>
              ) : spec ? (
                <>
                  <TextField
                    hint="原厂值从没记录过时可补录，以免改装后丢失。"
                    id={`${id}-r${index}-orig`}
                    label="原厂值（可选）"
                    maxLength={500}
                    onChange={(originalValue) =>
                      setRow(index, { originalValue })
                    }
                    value={row.originalValue}
                  />
                  {unitOptions.length > 0 ? (
                    <SelectField
                      id={`${id}-r${index}-orig-unit`}
                      label="原厂值单位"
                      onChange={(originalUnit) =>
                        setRow(index, { originalUnit })
                      }
                      options={unitOptions.map((u) => ({
                        value: u,
                        label: u,
                      }))}
                      value={row.originalUnit}
                    />
                  ) : null}
                </>
              ) : null}
              {rows.length > 1 ? (
                <div className="sm:col-span-2">
                  <Button
                    onClick={() =>
                      setRows((current) =>
                        current.filter((_, i) => i !== index),
                      )
                    }
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                    删除这一项
                  </Button>
                </div>
              ) : null}
            </div>
          );
        })}
        <Button
          disabled={rows.length >= 10}
          onClick={() =>
            setRows((current) => [
              ...current,
              {
                key: "",
                value: "",
                unit: "",
                originalValue: "",
                originalUnit: "",
              },
            ])
          }
          type="button"
          variant="outline"
        >
          <Plus aria-hidden="true" className="size-4" />
          再改一项
        </Button>
        <SelectField
          id={`${id}-confirm`}
          label="确认状态"
          onChange={setConfirmation}
          options={[
            { value: "UNCONFIRMED", label: "待核实" },
            { value: "CONFIRMED", label: "已确认（实物或单据核对过）" },
          ]}
          value={confirmation}
        />
        <TextField
          id={`${id}-reason`}
          label="变更原因"
          maxLength={500}
          onChange={setReason}
          placeholder="例如：4S 店更换 19 寸轮毂"
          required
          value={reason}
        />
      </form>
    </Dialog>
  );
}

type DialogState =
  | { kind: "edit" }
  | { kind: "link" }
  | { kind: "config" }
  | { kind: "void"; linkId: string }
  | null;

export function ModificationDetailPage({
  data,
}: {
  data: ModificationDetailDto;
}) {
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dialogKey, setDialogKey] = useState(0);
  const open = (next: Exclude<DialogState, null>) => {
    setDialogKey((n) => n + 1);
    setDialog(next);
  };
  const close = (isOpen: boolean) => {
    if (!isOpen) setDialog(null);
  };
  const vehicleHref = `/dashboard/vehicles/${encodeURIComponent(data.vehicle.id)}`;
  const active = data.vehicle.status === "ACTIVE";
  const { fields } = data;

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Link
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        href={`${vehicleHref}/modifications`}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        改装
      </Link>
      <header className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-foreground text-2xl font-semibold tracking-tight break-words sm:text-3xl">
            {fields.title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone="primary">
              {MODIFICATION_STATUS_LABELS[fields.status]}
            </Badge>
            <span className="text-muted-foreground text-sm">
              v{data.versionNumber} · {data.updatedByName} ·{" "}
              {formatBusinessDateTime(data.updatedAt)}
            </span>
          </div>
        </div>
        {active ? (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => open({ kind: "edit" })} variant="outline">
              <Pencil aria-hidden="true" className="size-4" />
              编辑计划
            </Button>
            {data.canApplyConfig ? (
              <Button onClick={() => open({ kind: "config" })}>
                <Settings2 aria-hidden="true" className="size-4" />
                更新当前配置
              </Button>
            ) : null}
          </div>
        ) : null}
      </header>

      <section className="border-border bg-surface mt-6 rounded-xl border p-5 shadow-sm sm:p-7">
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground text-sm">预算</dt>
            <dd className="text-foreground mt-1">
              {fields.budget ? yuan(fields.budget) : "未填"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground text-sm">目的</dt>
            <dd className="text-foreground mt-1 whitespace-pre-wrap">
              {fields.goal ?? "未填"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground text-sm">年检 / 法规影响</dt>
            <dd className="mt-1">
              <Badge tone={impactTone(fields.compliance)}>
                {MODIFICATION_IMPACT_LABELS[fields.compliance]}
              </Badge>
              {fields.complianceNote ? (
                <span className="text-muted-foreground ml-2 text-sm">
                  {fields.complianceNote}
                </span>
              ) : null}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground text-sm">对质保的影响</dt>
            <dd className="mt-1">
              <Badge tone={impactTone(fields.warrantyImpact)}>
                {MODIFICATION_IMPACT_LABELS[fields.warrantyImpact]}
              </Badge>
              {fields.warrantyNote ? (
                <span className="text-muted-foreground ml-2 text-sm">
                  {fields.warrantyNote}
                </span>
              ) : null}
            </dd>
          </div>
        </dl>
        {fields.compliance === "UNKNOWN" ||
        fields.compliance === "TO_VERIFY" ||
        fields.warrantyImpact === "UNKNOWN" ||
        fields.warrantyImpact === "TO_VERIFY" ? (
          <p className="text-muted-foreground mt-4 text-sm">
            合规和质保影响尚未核实。请以车管所、保险公司和厂家的正式答复为准。
          </p>
        ) : null}
        {fields.notes ? (
          <p className="text-foreground mt-4 text-sm whitespace-pre-wrap">
            {fields.notes}
          </p>
        ) : null}
      </section>

      <section aria-labelledby="candidates-heading" className="mt-8">
        <h2
          className="text-foreground text-lg font-semibold"
          id="candidates-heading"
        >
          候选方案（{fields.candidates.length}）
        </h2>
        {fields.candidates.length === 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">还没有候选方案。</p>
        ) : (
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {fields.candidates.map((candidate, index) => (
              <li
                className="border-border bg-surface rounded-xl border p-4 shadow-sm"
                key={index}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-foreground font-medium break-words">
                    {candidate.name}
                  </p>
                  {candidate.chosen ? (
                    <Badge tone="success">已选定</Badge>
                  ) : null}
                </div>
                <p className="text-muted-foreground mt-1 text-sm">
                  {candidate.estimate
                    ? `约 ${yuan(candidate.estimate)}`
                    : "价格未填"}
                  {candidate.partId
                    ? ` · 适配：${data.candidateFits[candidate.partId] ?? "未记录适配"}`
                    : ""}
                </p>
                {candidate.partId ? (
                  <Link
                    className="text-primary text-sm underline-offset-2 hover:underline"
                    href={`/dashboard/parts/${encodeURIComponent(candidate.partId)}`}
                  >
                    零件目录
                  </Link>
                ) : null}
                {candidate.url ? (
                  <p className="mt-1 text-sm">
                    <ProductLink url={candidate.url} />
                  </p>
                ) : null}
                {candidate.notes ? (
                  <p className="text-muted-foreground mt-1 text-sm">
                    {candidate.notes}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="links-heading" className="mt-8">
        <div className="flex items-center justify-between gap-4">
          <h2
            className="text-foreground text-lg font-semibold"
            id="links-heading"
          >
            施工、安装与配置变化
          </h2>
          {active ? (
            <Button onClick={() => open({ kind: "link" })} variant="outline">
              <Link2 aria-hidden="true" className="size-4" />
              添加关联
            </Button>
          ) : null}
        </div>
        {data.links.length === 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">
            还没有关联。完成后可关联施工记录、零件安装、前后照片和改装件的保养规则。
          </p>
        ) : (
          <ul className="mt-4 space-y-2">
            {data.links.map((link) => (
              <li
                className={`border-border bg-surface flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3 ${link.voided ? "opacity-60" : ""}`}
                key={link.id}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{MODIFICATION_LINK_LABELS[link.kind]}</Badge>
                    {link.href ? (
                      <Link
                        className="text-primary text-sm break-words underline-offset-2 hover:underline"
                        href={link.href}
                      >
                        {link.label}
                      </Link>
                    ) : (
                      <span className="text-foreground text-sm">
                        {link.label}
                      </span>
                    )}
                    {link.voided ? <Badge tone="danger">已作废</Badge> : null}
                  </div>
                  <p className="text-muted-foreground mt-1 text-xs">
                    {link.createdByName} ·{" "}
                    {formatBusinessDateTime(link.createdAt)}
                    {link.note ? ` · ${link.note}` : ""}
                    {link.voidReason ? ` · 作废原因：${link.voidReason}` : ""}
                  </p>
                </div>
                {data.canVoidLinks && !link.voided ? (
                  <Button
                    onClick={() => open({ kind: "void", linkId: link.id })}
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
      </section>

      <section aria-labelledby="history-heading" className="mt-8">
        <h2
          className="text-foreground text-lg font-semibold"
          id="history-heading"
        >
          计划历史
        </h2>
        <ul className="mt-3 space-y-1 text-sm">
          {data.history.map((version) => (
            <li className="text-muted-foreground" key={version.versionNumber}>
              v{version.versionNumber} ·{" "}
              {MODIFICATION_STATUS_LABELS[version.status]} ·{" "}
              {formatBusinessDateTime(version.createdAt)} ·{" "}
              {version.createdByName}
              {version.reason ? ` · ${version.reason}` : ""}
            </li>
          ))}
        </ul>
      </section>

      {dialog?.kind === "edit" ? (
        <ModificationDialog
          initial={fields}
          key={dialogKey}
          onOpenChange={close}
          open
          parts={data.options.parts}
          projectId={data.id}
          vehicleId={data.vehicle.id}
        />
      ) : null}
      {dialog?.kind === "link" ? (
        <LinkDialog data={data} key={dialogKey} onOpenChange={close} open />
      ) : null}
      {dialog?.kind === "config" ? (
        <ConfigDialog data={data} key={dialogKey} onOpenChange={close} open />
      ) : null}
      {dialog?.kind === "void" ? (
        <ReasonDialog
          description="作废后保留记录，只是不再算作这个项目的关联。配置值本身不会改回，需要时请用“更新当前配置”。"
          key={dialogKey}
          onOpenChange={close}
          open
          success="已作废"
          title="作废关联"
          url={`/api/admin/modification-links/${encodeURIComponent(dialog.linkId)}/void`}
        />
      ) : null}
    </div>
  );
}
