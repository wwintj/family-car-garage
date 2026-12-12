"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import {
  Badge,
  Field,
  TextField,
  sendJsonRequest,
  toIntegerOrNull,
} from "@/components/forms/form-controls";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast-provider";
import { formatBusinessDateTime } from "@/lib/business-time";
import {
  MAX_ATTACHMENT_BYTES,
  RULE_DRAFT_ACTION_LABELS,
  RULE_DRAFT_ACTIONS,
  RULE_DRAFT_STATUS_LABELS,
  TRUST_LEVEL_LABELS,
  type RuleDraftActionName,
  type RuleDraftDto,
  type TrustLevelName,
} from "@/lib/knowledge-types";

export function useKnowledgeSubmit() {
  const router = useRouter();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function submit<T = Record<string, unknown>>(
    url: string,
    method: "POST" | "PATCH",
    body: unknown,
    success: string | ((data: T) => string),
    onDone?: (data: T) => void,
  ): Promise<{ ok: true } | { ok: false; message: string }> {
    setError(null);
    setIsPending(true);
    const result = await sendJsonRequest<T>(
      url,
      method,
      body,
      "暂时无法保存，请稍后重试",
    );
    setIsPending(false);

    if (!result.ok) {
      setError(result.message);
      return { ok: false, message: result.message };
    }

    onDone?.(result.data);
    toast.success(
      typeof success === "function" ? success(result.data) : success,
    );
    router.refresh();
    return { ok: true };
  }

  return { error, setError, isPending, submit };
}

/** Sends the file itself as the request body; never throws. */
export async function uploadAttachmentFile(
  vehicleId: string,
  file: File,
): Promise<
  { ok: true; attachmentId: string } | { ok: false; message: string }
> {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return { ok: false, message: "文件超过 50 MB 上限" };
  }

  try {
    const response = await fetch(
      `/api/vehicles/${encodeURIComponent(vehicleId)}/attachments?name=${encodeURIComponent(file.name)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: file,
      },
    );
    const data = (await response.json().catch(() => null)) as {
      message?: string;
      attachmentId?: string;
    } | null;

    if (!response.ok || !data?.attachmentId) {
      return {
        ok: false,
        message: data?.message ?? "附件暂时无法上传，请稍后重试",
      };
    }

    return { ok: true, attachmentId: data.attachmentId };
  } catch {
    return { ok: false, message: "附件暂时无法上传，请稍后重试" };
  }
}

export function TrustBadge({ level }: { level: TrustLevelName }) {
  const tone =
    level === "OFFICIAL"
      ? "success"
      : level === "THIRD_PARTY"
        ? "primary"
        : "neutral";
  return <Badge tone={tone}>{TRUST_LEVEL_LABELS[level]}</Badge>;
}

export function DialogFooter({
  formId,
  isPending,
  onCancel,
  submitLabel = "保存",
}: {
  formId: string;
  isPending: boolean;
  onCancel: () => void;
  submitLabel?: string;
}) {
  return (
    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
      <Button disabled={isPending} onClick={onCancel} variant="outline">
        取消
      </Button>
      <Button disabled={isPending} form={formId} type="submit">
        {isPending ? "正在保存…" : submitLabel}
      </Button>
    </div>
  );
}

function describeInterval(
  km: number | null,
  months: number | null,
): string | null {
  const parts = [
    km !== null ? `${km.toLocaleString("zh-CN")} 公里` : null,
    months !== null ? `${months} 个月` : null,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(" 或 ") : null;
}

export function RuleDraftList({
  drafts,
  vehicleId,
  canManage,
  emptyText,
}: {
  drafts: RuleDraftDto[];
  vehicleId: string;
  canManage: boolean;
  emptyText: string;
}) {
  const [editing, setEditing] = useState<RuleDraftDto | null>(null);
  const [reviewing, setReviewing] = useState<{
    draft: RuleDraftDto;
    decision: "CONFIRMED" | "REJECTED";
  } | null>(null);

  if (drafts.length === 0) {
    return <p className="text-muted-foreground text-sm">{emptyText}</p>;
  }

  return (
    <>
      <ul className="space-y-3">
        {drafts.map((draft) => {
          const first = describeInterval(
            draft.firstIntervalKm,
            draft.firstIntervalMonths,
          );
          const every = describeInterval(
            draft.intervalKm,
            draft.intervalMonths,
          );

          return (
            <li className="border-border rounded-lg border p-4" key={draft.id}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-foreground font-medium">
                  {RULE_DRAFT_ACTION_LABELS[draft.action]}：{draft.itemName}
                </span>
                <Badge
                  tone={
                    draft.status === "CONFIRMED"
                      ? "success"
                      : draft.status === "REJECTED"
                        ? "danger"
                        : "primary"
                  }
                >
                  {RULE_DRAFT_STATUS_LABELS[draft.status]}
                </Badge>
                <Badge>{draft.origin === "AI" ? "AI 提取" : "手工录入"}</Badge>
              </div>
              <dl className="text-muted-foreground mt-2 space-y-1 text-sm">
                {first ? (
                  <div>
                    <dt className="inline">首次：</dt>
                    <dd className="inline">{first}</dd>
                  </div>
                ) : null}
                {every ? (
                  <div>
                    <dt className="inline">之后每：</dt>
                    <dd className="inline">{every}</dd>
                  </div>
                ) : null}
                {draft.condition ? (
                  <div>
                    <dt className="inline">条件：</dt>
                    <dd className="inline">{draft.condition}</dd>
                  </div>
                ) : null}
                {draft.notes ? (
                  <div>
                    <dt className="inline">备注：</dt>
                    <dd className="inline">{draft.notes}</dd>
                  </div>
                ) : null}
              </dl>
              <div className="mt-3 space-y-2">
                {draft.sources.length === 0 ? (
                  <p className="text-muted-foreground text-xs">
                    来源：无资料依据（用户经验）
                  </p>
                ) : (
                  draft.sources.map((source) => (
                    <div
                      className="bg-surface-soft rounded-md p-2 text-xs"
                      key={source.id}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <TrustBadge level={source.trustLevel} />
                        <a
                          className="text-primary hover:underline"
                          href={`/dashboard/vehicles/${encodeURIComponent(vehicleId)}/documents/${encodeURIComponent(source.documentId)}`}
                        >
                          {source.documentTitle}（第 {source.versionNumber} 版
                          {source.pageNumber
                            ? `，第 ${source.pageNumber} 页`
                            : ""}
                          ）
                        </a>
                      </div>
                      {source.excerpt ? (
                        <p className="text-muted-foreground mt-1 break-words whitespace-pre-wrap">
                          “{source.excerpt}”
                        </p>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
              <p className="text-muted-foreground mt-2 text-xs">
                {draft.createdByName} 创建于{" "}
                {formatBusinessDateTime(draft.createdAt)}
                {draft.reviewedAt
                  ? ` · ${draft.reviewedByName ?? ""} 审核于 ${formatBusinessDateTime(draft.reviewedAt)}${draft.reviewNote ? `：${draft.reviewNote}` : ""}`
                  : ""}
              </p>
              {canManage && draft.status === "PENDING_REVIEW" ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    onClick={() => setEditing(draft)}
                    size="sm"
                    variant="outline"
                  >
                    编辑
                  </Button>
                  <Button
                    onClick={() =>
                      setReviewing({ draft, decision: "CONFIRMED" })
                    }
                    size="sm"
                  >
                    确认
                  </Button>
                  <Button
                    onClick={() =>
                      setReviewing({ draft, decision: "REJECTED" })
                    }
                    size="sm"
                    variant="ghost"
                  >
                    驳回
                  </Button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {editing ? (
        <RuleDraftDialog
          draft={editing}
          onOpenChange={(open) => !open && setEditing(null)}
          open
          source={null}
          vehicleId={vehicleId}
        />
      ) : null}
      {reviewing ? (
        <ReviewDialog
          decision={reviewing.decision}
          draft={reviewing.draft}
          onOpenChange={(open) => !open && setReviewing(null)}
        />
      ) : null}
    </>
  );
}

function ReviewDialog({
  draft,
  decision,
  onOpenChange,
}: {
  draft: RuleDraftDto;
  decision: "CONFIRMED" | "REJECTED";
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [note, setNote] = useState("");
  const formId = `${id}-review`;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(
      `/api/admin/rule-drafts/${encodeURIComponent(draft.id)}`,
      "PATCH",
      { action: "review", decision, note: note || null },
      decision === "CONFIRMED" ? "已确认" : "已驳回",
      () => onOpenChange(false),
    );
  }

  return (
    <Dialog
      description={
        decision === "CONFIRMED"
          ? "确认后不能再修改。已确认的草稿会在 M5 转为正式保养规则，目前还不会产生提醒。"
          : "驳回后不能再修改。"
      }
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
          submitLabel={decision === "CONFIRMED" ? "确认" : "驳回"}
        />
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open
      title={`${decision === "CONFIRMED" ? "确认" : "驳回"}：${draft.itemName}`}
    >
      <form className="space-y-4" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <TextField
          id={`${id}-note`}
          label="审核说明（可选）"
          maxLength={500}
          onChange={setNote}
          value={note}
        />
      </form>
    </Dialog>
  );
}

export function RuleDraftDialog({
  draft,
  vehicleId,
  source,
  open,
  onOpenChange,
}: {
  draft: RuleDraftDto | null;
  vehicleId: string;
  /** For a new draft: the document version and chunks it cites. */
  source: { documentVersionId: string; chunkIds: string[] } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [form, setForm] = useState({
    itemName: draft?.itemName ?? "",
    action: (draft?.action ?? "REPLACE") as RuleDraftActionName,
    firstIntervalKm: draft?.firstIntervalKm?.toString() ?? "",
    firstIntervalMonths: draft?.firstIntervalMonths?.toString() ?? "",
    intervalKm: draft?.intervalKm?.toString() ?? "",
    intervalMonths: draft?.intervalMonths?.toString() ?? "",
    condition: draft?.condition ?? "",
    notes: draft?.notes ?? "",
  });
  const update = <K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K],
  ) => setForm((current) => ({ ...current, [key]: value }));
  const formId = `${id}-draft`;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = {
      itemName: form.itemName,
      action: form.action,
      firstIntervalKm: toIntegerOrNull(form.firstIntervalKm),
      firstIntervalMonths: toIntegerOrNull(form.firstIntervalMonths),
      intervalKm: toIntegerOrNull(form.intervalKm),
      intervalMonths: toIntegerOrNull(form.intervalMonths),
      condition: form.condition || null,
      notes: form.notes || null,
    };
    const close = () => onOpenChange(false);

    if (draft) {
      void submit(
        `/api/admin/rule-drafts/${encodeURIComponent(draft.id)}`,
        "PATCH",
        { action: "edit", fields },
        "草稿已保存",
        close,
      );
    } else {
      void submit(
        `/api/admin/vehicles/${encodeURIComponent(vehicleId)}/rule-drafts`,
        "POST",
        {
          fields,
          documentVersionId: source?.documentVersionId ?? null,
          chunkIds: source?.chunkIds ?? [],
        },
        "草稿已保存，待审核",
        close,
      );
    }
  }

  return (
    <Dialog
      className="max-w-xl"
      description={
        draft
          ? "只能修改待审核的草稿。"
          : source
            ? `将引用所选的 ${source.chunkIds.length} 个段落作为来源。`
            : "没有引用资料，来源会显示为“用户经验”。"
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
      title={draft ? "编辑规则草稿" : "新建规则草稿"}
    >
      <form className="space-y-4" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
          <TextField
            id={`${id}-item`}
            label="保养项目"
            maxLength={100}
            onChange={(value) => update("itemName", value)}
            required
            value={form.itemName}
          />
          <Field id={`${id}-action`} label="动作">
            <Select
              id={`${id}-action`}
              onChange={(event) =>
                update("action", event.target.value as RuleDraftActionName)
              }
              value={form.action}
            >
              {RULE_DRAFT_ACTIONS.map((action) => (
                <option key={action} value={action}>
                  {RULE_DRAFT_ACTION_LABELS[action]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id={`${id}-fkm`}
            inputMode="numeric"
            label="首次（公里）"
            onChange={(value) => update("firstIntervalKm", value)}
            value={form.firstIntervalKm}
          />
          <TextField
            id={`${id}-fmo`}
            inputMode="numeric"
            label="首次（月）"
            onChange={(value) => update("firstIntervalMonths", value)}
            value={form.firstIntervalMonths}
          />
          <TextField
            id={`${id}-km`}
            inputMode="numeric"
            label="之后每（公里）"
            onChange={(value) => update("intervalKm", value)}
            value={form.intervalKm}
          />
          <TextField
            id={`${id}-mo`}
            inputMode="numeric"
            label="之后每（月）"
            onChange={(value) => update("intervalMonths", value)}
            value={form.intervalMonths}
          />
        </div>
        <TextField
          hint="例如：恶劣路况下周期减半"
          id={`${id}-cond`}
          label="条件说明"
          maxLength={500}
          onChange={(value) => update("condition", value)}
          value={form.condition}
        />
        <Field id={`${id}-notes`} label="备注">
          <Textarea
            id={`${id}-notes`}
            maxLength={1000}
            onChange={(event) => update("notes", event.target.value)}
            rows={3}
            value={form.notes}
          />
        </Field>
      </form>
    </Dialog>
  );
}
