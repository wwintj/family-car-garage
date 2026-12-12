"use client";

import { useId, useState } from "react";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import Link from "next/link";

import {
  Badge,
  CheckboxField,
  TextField,
} from "@/components/forms/form-controls";
import {
  DialogFooter,
  useKnowledgeSubmit,
} from "@/components/knowledge/knowledge-shared";
import {
  SelectField,
  TextAreaField,
  orNull,
} from "@/components/warranty/warranty-shared";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import {
  MAX_TARIFF_BANDS,
  TARIFF_KIND_LABELS,
  bandText,
  pickRate,
  validateBands,
  type TariffBand,
  type TariffKindName,
} from "@/lib/tariff-estimate";
import type {
  TariffDto,
  TariffPageDto,
  TariffRateDto,
} from "@/lib/tariff-types";

const DEFAULT_BANDS: TariffBand[] = [
  { name: "峰", start: "08:00", end: "22:00", price: "" },
  { name: "谷", start: "22:00", end: "08:00", price: "" },
];

type RateForm = {
  effectiveFrom: string;
  kind: TariffKindName;
  fixedPrice: string;
  bands: TariffBand[];
  note: string;
};

function rateBody(form: RateForm) {
  return {
    effectiveFrom: form.effectiveFrom,
    kind: form.kind,
    fixedPrice: form.kind === "FIXED" ? form.fixedPrice : null,
    bands: form.kind === "TIME_OF_USE" ? form.bands : [],
    note: orNull(form.note),
  };
}

function RateFields({
  id,
  form,
  onChange,
}: {
  id: string;
  form: RateForm;
  onChange: (form: RateForm) => void;
}) {
  const setBand = (index: number, key: keyof TariffBand, value: string) =>
    onChange({
      ...form,
      bands: form.bands.map((band, i) =>
        i === index ? { ...band, [key]: value } : band,
      ),
    });
  const issues =
    form.kind === "TIME_OF_USE" && form.bands.every((band) => band.price)
      ? validateBands(form.bands)
      : [];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          hint="这一天及以后的充电按这个价格估算。"
          id={`${id}-from`}
          label="生效日期"
          onChange={(value) => onChange({ ...form, effectiveFrom: value })}
          required
          type="date"
          value={form.effectiveFrom}
        />
        <SelectField
          id={`${id}-kind`}
          label="计价方式"
          onChange={(kind) => onChange({ ...form, kind })}
          options={(Object.keys(TARIFF_KIND_LABELS) as TariffKindName[]).map(
            (value) => ({ value, label: TARIFF_KIND_LABELS[value] }),
          )}
          value={form.kind}
        />
      </div>
      {form.kind === "FIXED" ? (
        <TextField
          id={`${id}-price`}
          inputMode="decimal"
          label="单价（元/kWh）"
          onChange={(value) => onChange({ ...form, fixedPrice: value })}
          placeholder="例如 0.5583"
          required
          value={form.fixedPrice}
        />
      ) : (
        <fieldset className="space-y-3">
          <legend className="text-foreground text-sm font-medium">
            时段（北京时间，需正好覆盖 24 小时；结束早于开始表示跨零点）
          </legend>
          {form.bands.map((band, index) => (
            <div
              className="grid grid-cols-[1fr_1fr_1fr_1fr_auto] items-end gap-2"
              key={index}
            >
              <TextField
                id={`${id}-b${index}-name`}
                label="名称"
                maxLength={20}
                onChange={(value) => setBand(index, "name", value)}
                required
                value={band.name}
              />
              <TextField
                id={`${id}-b${index}-start`}
                label="开始"
                onChange={(value) => setBand(index, "start", value)}
                placeholder="08:00"
                required
                value={band.start}
              />
              <TextField
                id={`${id}-b${index}-end`}
                label="结束"
                onChange={(value) => setBand(index, "end", value)}
                placeholder="22:00"
                required
                value={band.end}
              />
              <TextField
                id={`${id}-b${index}-price`}
                inputMode="decimal"
                label="元/kWh"
                onChange={(value) => setBand(index, "price", value)}
                required
                value={band.price}
              />
              <Button
                aria-label={`删除时段 ${band.name || index + 1}`}
                disabled={form.bands.length <= 2}
                onClick={() =>
                  onChange({
                    ...form,
                    bands: form.bands.filter((_, i) => i !== index),
                  })
                }
                size="icon"
                type="button"
                variant="ghost"
              >
                <Trash2 aria-hidden="true" className="size-4" />
              </Button>
            </div>
          ))}
          <Button
            disabled={form.bands.length >= MAX_TARIFF_BANDS}
            onClick={() =>
              onChange({
                ...form,
                bands: [
                  ...form.bands,
                  { name: "", start: "", end: "", price: "" },
                ],
              })
            }
            type="button"
            variant="outline"
          >
            <Plus aria-hidden="true" className="size-4" />
            加一个时段
          </Button>
          {issues.length > 0 ? (
            <InlineAlert message={issues.join("；")} variant="error" />
          ) : null}
        </fieldset>
      )}
      <TextField
        hint="例如电网公告编号或账单月份。"
        id={`${id}-note`}
        label="依据（可选）"
        maxLength={300}
        onChange={(value) => onChange({ ...form, note: value })}
        value={form.note}
      />
    </div>
  );
}

function newRateForm(today: string, from?: TariffRateDto | null): RateForm {
  return {
    effectiveFrom: today,
    kind: from?.kind ?? "TIME_OF_USE",
    fixedPrice: from?.fixedPrice ?? "",
    bands:
      from && from.bands.length > 0
        ? from.bands.map((band) => ({ ...band }))
        : DEFAULT_BANDS.map((band) => ({ ...band })),
    note: "",
  };
}

function CreateDialog({
  open,
  onOpenChange,
  today,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  today: string;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [name, setName] = useState("家里充电桩");
  const [notes, setNotes] = useState("");
  const [rate, setRate] = useState(() => newRateForm(today));
  const formId = `${id}-create`;

  return (
    <Dialog
      className="max-w-2xl"
      description="电价只用来估算家充费用，估算的金额在费用中心单独显示，不算作实际支出。"
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
          submitLabel="创建"
        />
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title="新建电价方案"
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void submit(
            "/api/tariffs",
            "POST",
            { name, notes: orNull(notes), rate: rateBody(rate) },
            "电价方案已创建",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <TextField
          id={`${id}-name`}
          label="方案名称"
          maxLength={80}
          onChange={setName}
          required
          value={name}
        />
        <TextAreaField
          id={`${id}-notes`}
          label="备注（可选）"
          maxLength={500}
          onChange={setNotes}
          rows={2}
          value={notes}
        />
        <RateFields form={rate} id={`${id}-rate`} onChange={setRate} />
      </form>
    </Dialog>
  );
}

function RateDialog({
  open,
  onOpenChange,
  tariff,
  today,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tariff: TariffDto;
  today: string;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [rate, setRate] = useState(() =>
    newRateForm(today, pickRate(tariff.rates, today)),
  );
  const formId = `${id}-rate`;

  return (
    <Dialog
      className="max-w-2xl"
      description="调价不会改动已经估算过的充电记录。同一生效日期再录一次视为更正，以最后录入的为准。"
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
          submitLabel="保存新电价"
        />
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title={`调整电价：${tariff.name}`}
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void submit(
            `/api/tariffs/${encodeURIComponent(tariff.id)}/rates`,
            "POST",
            rateBody(rate),
            "新电价已保存",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <RateFields form={rate} id={`${id}-fields`} onChange={setRate} />
      </form>
    </Dialog>
  );
}

function EditDialog({
  open,
  onOpenChange,
  tariff,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tariff: TariffDto;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [name, setName] = useState(tariff.name);
  const [notes, setNotes] = useState(tariff.notes ?? "");
  const [archived, setArchived] = useState(tariff.isArchived);
  const formId = `${id}-edit`;

  return (
    <Dialog
      className="max-w-md"
      description="停用后不能再用于新的估算，历史记录不受影响。"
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
      title="编辑电价方案"
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void submit(
            `/api/tariffs/${encodeURIComponent(tariff.id)}`,
            "PATCH",
            { name, notes: orNull(notes), isArchived: archived },
            "电价方案已更新",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <TextField
          id={`${id}-name`}
          label="方案名称"
          maxLength={80}
          onChange={setName}
          required
          value={name}
        />
        <TextAreaField
          id={`${id}-notes`}
          label="备注（可选）"
          maxLength={500}
          onChange={setNotes}
          rows={2}
          value={notes}
        />
        <CheckboxField
          checked={archived}
          label="停用这个方案"
          onChange={setArchived}
        />
      </form>
    </Dialog>
  );
}

function RateSummary({ rate }: { rate: TariffRateDto }) {
  return rate.kind === "FIXED" ? (
    <span>{rate.fixedPrice} 元/kWh</span>
  ) : (
    <span>{rate.bands.map(bandText).join("；")}</span>
  );
}

type Dialogs =
  | { kind: "create" }
  | { kind: "rate"; tariff: TariffDto }
  | { kind: "edit"; tariff: TariffDto }
  | null;

export function TariffPage({ data }: { data: TariffPageDto }) {
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [dialogKey, setDialogKey] = useState(0);
  const open = (next: Exclude<Dialogs, null>) => {
    setDialogKey((key) => key + 1);
    setDialog(next);
  };
  const close = (isOpen: boolean) => {
    if (!isOpen) setDialog(null);
  };

  return (
    <div className="mx-auto w-full max-w-4xl">
      <Link
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        href="/dashboard/costs"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        费用中心
      </Link>
      <header className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            电价方案
          </h1>
          <p className="text-muted-foreground mt-2 max-w-2xl">
            记录家里充电的电价，录入充电时可以按电价估算费用。每次调价新增一条，历史价格保留，旧记录的估算不会被改动。
            {data.canManage ? "" : "电价由超级管理员维护。"}
          </p>
        </div>
        {data.canManage ? (
          <Button onClick={() => open({ kind: "create" })} variant="outline">
            <Plus aria-hidden="true" className="size-4" />
            新建方案
          </Button>
        ) : null}
      </header>

      {data.tariffs.length === 0 ? (
        <p className="text-muted-foreground mt-8 text-sm">还没有电价方案。</p>
      ) : (
        <ul className="mt-8 space-y-4">
          {data.tariffs.map((tariff) => {
            const current = pickRate(tariff.rates, data.today);
            return (
              <li
                className="border-border bg-surface rounded-xl border p-5 shadow-sm"
                key={tariff.id}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-foreground font-semibold">
                      {tariff.name}
                    </p>
                    <p className="text-muted-foreground text-sm">
                      {current ? (
                        <>
                          今天适用：{TARIFF_KIND_LABELS[current.kind]} ·{" "}
                          <RateSummary rate={current} />
                        </>
                      ) : (
                        "今天还没有生效的价格"
                      )}
                    </p>
                    {tariff.notes ? (
                      <p className="text-muted-foreground mt-1 text-sm">
                        {tariff.notes}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {tariff.isArchived ? (
                      <Badge>已停用</Badge>
                    ) : (
                      <Badge tone="success">使用中</Badge>
                    )}
                    <Badge>已用于 {tariff.usageCount} 次估算</Badge>
                    {data.canManage ? (
                      <>
                        {!tariff.isArchived ? (
                          <Button
                            onClick={() => open({ kind: "rate", tariff })}
                            size="sm"
                            variant="outline"
                          >
                            调整电价
                          </Button>
                        ) : null}
                        <Button
                          onClick={() => open({ kind: "edit", tariff })}
                          size="sm"
                          variant="ghost"
                        >
                          编辑
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
                <details className="mt-3">
                  <summary className="text-muted-foreground cursor-pointer text-sm">
                    价格历史（{tariff.rates.length}）
                  </summary>
                  <ul className="mt-2 space-y-2 text-sm">
                    {tariff.rates.map((rate) => (
                      <li
                        className="border-border border-l-2 pl-3"
                        key={rate.id}
                      >
                        <p className="text-foreground">
                          {rate.effectiveFrom} 起 ·{" "}
                          {TARIFF_KIND_LABELS[rate.kind]} ·{" "}
                          <RateSummary rate={rate} />
                          {rate.id === current?.id ? (
                            <span className="ml-2">
                              <Badge tone="primary">当前</Badge>
                            </span>
                          ) : null}
                        </p>
                        <p className="text-muted-foreground text-xs">
                          {rate.createdByName} 录入
                          {rate.note ? ` · ${rate.note}` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      )}

      {dialog?.kind === "create" ? (
        <CreateDialog
          key={dialogKey}
          onOpenChange={close}
          open
          today={data.today}
        />
      ) : null}
      {dialog?.kind === "rate" ? (
        <RateDialog
          key={dialogKey}
          onOpenChange={close}
          open
          tariff={dialog.tariff}
          today={data.today}
        />
      ) : null}
      {dialog?.kind === "edit" ? (
        <EditDialog
          key={dialogKey}
          onOpenChange={close}
          open
          tariff={dialog.tariff}
        />
      ) : null}
    </div>
  );
}
