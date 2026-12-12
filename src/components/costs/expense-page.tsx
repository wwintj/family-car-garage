"use client";

import { useId, useState } from "react";
import { ArrowLeft, Plus } from "lucide-react";
import Link from "next/link";

import { Badge, TextField } from "@/components/forms/form-controls";
import {
  DialogFooter,
  useKnowledgeSubmit,
} from "@/components/knowledge/knowledge-shared";
import {
  ReasonDialog,
  SelectField,
  TextAreaField,
  orNull,
} from "@/components/warranty/warranty-shared";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { formatBusinessDateTime } from "@/lib/business-time";
import { COST_CATEGORY_LABELS, formatYuan } from "@/lib/cost-report";
import type {
  ExpenseCategoryName,
  ExpenseDto,
  ExpensePageDto,
  ExpenseVersionDto,
} from "@/lib/cost-types";

const CATEGORIES: ExpenseCategoryName[] = [
  "INSURANCE",
  "PARKING",
  "TOLL",
  "CAR_WASH",
  "INSPECTION",
  "TAX_FEE",
  "FINE",
  "ACCESSORY",
  "OTHER",
];

const SPREAD_HINT: Partial<Record<ExpenseCategoryName, string>> = {
  INSURANCE: "保险一般填保单起止日期，消耗口径会按天平摊到这段时间。",
  TAX_FEE: "车船税等按年缴纳的，可以填覆盖期间按天平摊。",
};

function ExpenseDialog({
  open,
  onOpenChange,
  data,
  expense,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: ExpensePageDto;
  expense: ExpenseDto | null;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const latest = expense?.latest;
  const [form, setForm] = useState({
    category: (latest?.category ?? "PARKING") as ExpenseCategoryName,
    title: latest?.title ?? "",
    amount: latest?.amount ?? "",
    paidOn: latest?.paidOn ?? "",
    occurredOn: latest?.occurredOn ?? data.today,
    coverageStart: latest?.coverageStart ?? "",
    coverageEnd: latest?.coverageEnd ?? "",
    payee: latest?.payee ?? "",
    attachmentId: latest?.attachment?.id ?? "",
    notes: latest?.notes ?? "",
    reason: "",
  });
  const set = (key: keyof typeof form) => (value: string) =>
    setForm((state) => ({ ...state, [key]: value }));
  const formId = `${id}-expense`;
  const base = `/api/vehicles/${encodeURIComponent(data.vehicle.id)}/expenses`;

  return (
    <Dialog
      className="max-w-2xl"
      description="金额不知道可以先空着，统计时单列为“金额未知”，不会当作 0。"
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
      title={expense ? "更正费用" : "记一笔费用"}
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          const fields = {
            category: form.category,
            title: form.title,
            amount: orNull(form.amount),
            paidOn: orNull(form.paidOn),
            occurredOn: form.occurredOn,
            coverageStart: orNull(form.coverageStart),
            coverageEnd: orNull(form.coverageEnd),
            payee: orNull(form.payee),
            attachmentId: orNull(form.attachmentId),
            notes: orNull(form.notes),
          };
          void submit(
            expense ? `${base}/${encodeURIComponent(expense.id)}` : base,
            expense ? "PATCH" : "POST",
            expense ? { fields, reason: form.reason } : { fields },
            expense ? "费用已更正" : "费用已记录",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            hint={SPREAD_HINT[form.category]}
            id={`${id}-category`}
            label="类别"
            onChange={(value) => setForm((s) => ({ ...s, category: value }))}
            options={CATEGORIES.map((value) => ({
              value,
              label: COST_CATEGORY_LABELS[value],
            }))}
            value={form.category}
          />
          <TextField
            id={`${id}-title`}
            label="名称"
            maxLength={120}
            onChange={set("title")}
            placeholder="例如：商业险续保"
            required
            value={form.title}
          />
          <TextField
            id={`${id}-amount`}
            inputMode="decimal"
            label="金额（元，可空）"
            onChange={set("amount")}
            value={form.amount}
          />
          <TextField
            id={`${id}-payee`}
            label="收款方（可选）"
            maxLength={120}
            onChange={set("payee")}
            value={form.payee}
          />
          <TextField
            id={`${id}-occurred`}
            label="发生日期"
            onChange={set("occurredOn")}
            required
            type="date"
            value={form.occurredOn}
          />
          <TextField
            hint="不填就按发生日期计入现金口径。"
            id={`${id}-paid`}
            label="付款日期（可选）"
            onChange={set("paidOn")}
            type="date"
            value={form.paidOn}
          />
          <TextField
            id={`${id}-cov-start`}
            label="覆盖开始（可选）"
            onChange={set("coverageStart")}
            type="date"
            value={form.coverageStart}
          />
          <TextField
            id={`${id}-cov-end`}
            label="覆盖结束（可选）"
            onChange={set("coverageEnd")}
            type="date"
            value={form.coverageEnd}
          />
        </div>
        <SelectField
          hint="先在“资料”页上传发票或保单，再在这里选择。"
          id={`${id}-file`}
          label="凭证附件（可选）"
          onChange={set("attachmentId")}
          options={[
            { value: "", label: "不关联" },
            ...data.attachments.map((file) => ({
              value: file.id,
              label: file.name,
            })),
          ]}
          value={form.attachmentId}
        />
        <TextAreaField
          id={`${id}-notes`}
          label="备注（可选）"
          maxLength={2000}
          onChange={set("notes")}
          value={form.notes}
        />
        {expense ? (
          <TextField
            id={`${id}-reason`}
            label="更正原因"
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

function VersionLine({ version }: { version: ExpenseVersionDto }) {
  return (
    <li className="border-border border-l-2 pl-3">
      <p className="text-foreground">
        v{version.versionNumber} · {COST_CATEGORY_LABELS[version.category]} ·{" "}
        {version.title} · {formatYuan(version.amount)}
        {version.isVoided ? "（作废）" : ""}
      </p>
      <p className="text-muted-foreground text-xs">
        {version.createdByName} · {formatBusinessDateTime(version.createdAt)}
        {version.correctionReason ? ` · 原因：${version.correctionReason}` : ""}
      </p>
    </li>
  );
}

type Dialogs =
  | { kind: "expense"; expense: ExpenseDto | null }
  | { kind: "void"; expense: ExpenseDto }
  | null;

export function ExpensePage({ data }: { data: ExpensePageDto }) {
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
    <div className="mx-auto w-full max-w-4xl">
      <Link
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        href={vehicleHref}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {data.vehicle.name}
      </Link>
      <header className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            其他费用
          </h1>
          <p className="text-muted-foreground mt-2 max-w-2xl">
            保险、停车、通行费、洗车、年检、税费等。加油充电、维修保养、零件请在各自页面记录。
            汇总见
            <Link
              className="text-primary mx-1 hover:underline"
              href={`/dashboard/costs?vehicleId=${encodeURIComponent(data.vehicle.id)}`}
            >
              费用中心
            </Link>
            。
          </p>
        </div>
        {active ? (
          <Button
            onClick={() => open({ kind: "expense", expense: null })}
            variant="outline"
          >
            <Plus aria-hidden="true" className="size-4" />
            记一笔
          </Button>
        ) : null}
      </header>

      {data.expenses.length === 0 ? (
        <p className="text-muted-foreground mt-8 text-sm">还没有记录。</p>
      ) : (
        <ul className="mt-8 space-y-3">
          {data.expenses.map((expense) => {
            const latest = expense.latest;
            return (
              <li
                className="border-border bg-surface rounded-xl border p-4 shadow-sm"
                key={expense.id}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p
                      className={
                        latest.isVoided
                          ? "text-muted-foreground font-semibold line-through"
                          : "text-foreground font-semibold"
                      }
                    >
                      {latest.title}
                    </p>
                    <p className="text-muted-foreground text-sm">
                      {COST_CATEGORY_LABELS[latest.category]} ·{" "}
                      {latest.occurredOn}
                      {latest.paidOn && latest.paidOn !== latest.occurredOn
                        ? ` · ${latest.paidOn} 付款`
                        : ""}
                      {latest.coverageStart
                        ? ` · 覆盖 ${latest.coverageStart} 至 ${latest.coverageEnd}`
                        : ""}
                      {latest.payee ? ` · ${latest.payee}` : ""}
                    </p>
                    {latest.attachment ? (
                      <a
                        className="text-primary text-sm hover:underline"
                        href={`/api/attachments/${encodeURIComponent(latest.attachment.id)}`}
                      >
                        凭证：{latest.attachment.name}
                      </a>
                    ) : null}
                    {latest.notes ? (
                      <p className="text-muted-foreground mt-1 text-sm whitespace-pre-line">
                        {latest.notes}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-foreground font-semibold tabular-nums">
                      {formatYuan(latest.amount)}
                    </span>
                    {latest.isVoided ? (
                      <Badge tone="danger">已作废</Badge>
                    ) : null}
                    {latest.amount === null && !latest.isVoided ? (
                      <Badge>金额未知</Badge>
                    ) : null}
                    {data.canCorrect && !latest.isVoided ? (
                      <>
                        <Button
                          onClick={() => open({ kind: "expense", expense })}
                          size="sm"
                          variant="outline"
                        >
                          更正
                        </Button>
                        <Button
                          onClick={() => open({ kind: "void", expense })}
                          size="sm"
                          variant="ghost"
                        >
                          作废
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
                {expense.history.length > 1 ? (
                  <details className="mt-2">
                    <summary className="text-muted-foreground cursor-pointer text-sm">
                      更正历史（{expense.history.length} 个版本）
                    </summary>
                    <ul className="mt-2 space-y-2 text-sm">
                      {expense.history.map((version) => (
                        <VersionLine
                          key={version.versionNumber}
                          version={version}
                        />
                      ))}
                    </ul>
                  </details>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {!data.canCorrect ? (
        <p className="text-muted-foreground mt-4 text-sm">
          记错了请联系超级管理员更正或作废。
        </p>
      ) : null}

      {dialog?.kind === "expense" ? (
        <ExpenseDialog
          data={data}
          expense={dialog.expense}
          key={dialogKey}
          onOpenChange={close}
          open
        />
      ) : null}
      {dialog?.kind === "void" ? (
        <ReasonDialog
          description="作废后这笔费用不再计入统计，记录和历史保留。"
          key={dialogKey}
          onOpenChange={close}
          open
          success="费用已作废"
          title={`作废：${dialog.expense.latest.title}`}
          url={`/api/vehicles/${encodeURIComponent(data.vehicle.id)}/expenses/${encodeURIComponent(dialog.expense.id)}/void`}
        />
      ) : null}
    </div>
  );
}
