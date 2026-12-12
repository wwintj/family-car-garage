"use client";

import { useId, useState } from "react";

import { Badge, Field, TextField } from "@/components/forms/form-controls";
import {
  DialogFooter,
  useKnowledgeSubmit,
} from "@/components/knowledge/knowledge-shared";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  TERM_STATE_LABELS,
  type TermState,
  type TermStatus,
} from "@/lib/warranty-types";

export function SelectField<T extends string>({
  id,
  label,
  hint,
  value,
  onChange,
  options,
}: {
  id: string;
  label: string;
  hint?: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: string }[];
}) {
  return (
    <Field hint={hint} id={id} label={label}>
      <Select
        id={id}
        onChange={(event) => onChange(event.target.value as T)}
        value={value}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function TextAreaField({
  id,
  label,
  hint,
  value,
  onChange,
  maxLength,
  rows = 3,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  rows?: number;
}) {
  return (
    <Field hint={hint} id={id} label={label}>
      <Textarea
        className="min-h-0"
        id={id}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        rows={rows}
        value={value}
      />
    </Field>
  );
}

const STATE_TONES: Record<
  TermState,
  "neutral" | "success" | "danger" | "primary"
> = {
  VOIDED: "neutral",
  NOT_STARTED: "neutral",
  ACTIVE: "success",
  EXPIRING: "primary",
  EXPIRED: "danger",
  UNKNOWN: "neutral",
};

export function TermBadge({ state }: { state: TermState }) {
  return <Badge tone={STATE_TONES[state]}>{TERM_STATE_LABELS[state]}</Badge>;
}

function kmNumber(value: string): string {
  const [whole] = value.split(".");
  return Number(whole).toLocaleString("zh-CN");
}

/** "剩 45 天 / 剩 1,200 km" or "已过期 3 天", from the computed status. */
export function termRemainingText(status: TermStatus): string | null {
  const parts: string[] = [];
  if (status.daysLeft !== null) {
    parts.push(
      status.daysLeft >= 0
        ? `剩 ${status.daysLeft} 天`
        : `已过 ${-status.daysLeft} 天`,
    );
  }
  if (status.kmLeft !== null) {
    parts.push(
      status.kmLeft.startsWith("-")
        ? `已超 ${kmNumber(status.kmLeft.slice(1))} km`
        : `剩 ${kmNumber(status.kmLeft)} km`,
    );
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function formatKm(value: string | null): string {
  return value === null ? "未填" : `${kmNumber(value)} km`;
}

export function rangeText(from: string | null, to: string | null): string {
  if (!from && !to) return "未填";
  return `${from ?? "?"} 至 ${to ?? "?"}`;
}

/** Asks for a reason, then POSTs `{ reason }` to `url`. */
export function ReasonDialog({
  open,
  onOpenChange,
  url,
  title,
  description,
  success,
  submitLabel = "确认作废",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  url: string;
  title: string;
  description: string;
  success: string;
  submitLabel?: string;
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
          void submit(url, "POST", { reason }, success, () => {
            setReason("");
            onOpenChange(false);
          });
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

export const orNull = (value: string) => (value.trim() === "" ? null : value);
