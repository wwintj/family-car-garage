"use client";

import { useId, useState, type FormEvent } from "react";
import { ImageUp, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import {
  Badge,
  CheckboxField,
  Field,
  sendJsonRequest,
} from "@/components/forms/form-controls";
import { uploadAttachmentFile } from "@/components/knowledge/knowledge-shared";
import { Button } from "@/components/ui/button";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  AI_DRAFT_IMAGE_MAX_BYTES,
  AI_DRAFT_IMAGE_TYPES,
  AI_DRAFT_KIND_HINTS,
  AI_DRAFT_KIND_LABELS,
  AI_DRAFT_KINDS,
  AI_DRAFT_STATUS_LABELS,
  AI_DRAFT_TEXT_MAX,
  type AiDraftKindName,
  type AiDraftsPageDto,
} from "@/lib/ai-draft-types";
import { formatBusinessDateTime } from "@/lib/business-time";

const STATUS_TONES = {
  PENDING: "primary",
  CONFIRMING: "neutral",
  CONFIRMED: "success",
  DISCARDED: "neutral",
} as const;

export function AiDraftsPage({ data }: { data: AiDraftsPageDto }) {
  const id = useId();
  const router = useRouter();
  const [vehicleId, setVehicleId] = useState(data.vehicles[0]?.id ?? "");
  const [kind, setKind] = useState<AiDraftKindName>("ENERGY_RECORD");
  const [source, setSource] = useState<"TEXT" | "IMAGE">(
    data.aiReady.text ? "TEXT" : "IMAGE",
  );
  const [text, setText] = useState("");
  const [attachmentId, setAttachmentId] = useState("");
  const [note, setNote] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [uploading, setUploading] = useState(false);

  const vehicle = data.vehicles.find((entry) => entry.id === vehicleId);
  const ready = source === "TEXT" ? data.aiReady.text : data.aiReady.image;

  async function upload(file: File | undefined) {
    if (!file || !vehicleId) return;
    if (!(AI_DRAFT_IMAGE_TYPES as readonly string[]).includes(file.type)) {
      setError("只支持 PNG / JPEG / WebP 图片");
      return;
    }
    if (file.size > AI_DRAFT_IMAGE_MAX_BYTES) {
      setError("图片不能超过 4 MB");
      return;
    }
    setError(null);
    setUploading(true);
    const result = await uploadAttachmentFile(vehicleId, file);
    setUploading(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setAttachmentId(result.attachmentId);
    router.refresh();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending || !vehicleId) return;
    setError(null);
    setIsPending(true);
    const body =
      source === "TEXT"
        ? { vehicleId, source, kind, text }
        : {
            vehicleId,
            source,
            kind,
            attachmentId,
            consent,
            note: note || null,
          };
    const response = await sendJsonRequest<{ draftId: string }>(
      "/api/ai-drafts",
      "POST",
      body,
      "草稿暂时无法生成，请稍后重试",
    );
    setIsPending(false);
    if (!response.ok) {
      setError(response.message);
      return;
    }
    router.push(`/dashboard/ai/drafts/${response.data.draftId}`);
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header>
        <Link
          className="text-muted-foreground hover:text-primary text-sm"
          href="/dashboard/ai"
        >
          ← AI 助手
        </Link>
        <h1 className="text-foreground mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
          AI 草稿
        </h1>
        <p className="text-muted-foreground mt-2">
          用一段文字或一张图片（小票、商品截图、工单照片）生成记录草稿。草稿不会自动写入：你核对、修改并确认后，才会按手工录入同样的规则保存。
        </p>
      </header>

      {data.vehicles.length === 0 ? (
        <p className="text-muted-foreground border-border bg-surface mt-8 rounded-xl border px-6 py-10 text-center text-sm">
          没有可以新建草稿的车辆。
        </p>
      ) : (
        <form
          className="border-border bg-surface mt-8 space-y-4 rounded-xl border p-5 shadow-sm sm:p-7"
          onSubmit={handleSubmit}
        >
          {error ? <InlineAlert message={error} variant="error" /> : null}
          {!data.aiReady.text || !data.aiReady.image ? (
            <p className="border-border bg-surface-soft text-muted-foreground rounded-lg border px-3 py-2 text-sm">
              {!data.aiReady.text && !data.aiReady.image
                ? "AI 草稿暂不可用。"
                : !data.aiReady.text
                  ? "文字草稿暂不可用（没有可用的草稿生成模型）。"
                  : "图片识别暂不可用（没有可用的视觉模型）。"}
              {data.aiReady.reason ? ` ${data.aiReady.reason}` : ""}
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={`${id}-vehicle`} label="车辆">
              <Select
                id={`${id}-vehicle`}
                onChange={(event) => {
                  setVehicleId(event.target.value);
                  setAttachmentId("");
                }}
                value={vehicleId}
              >
                {data.vehicles.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id={`${id}-kind`} label="草稿类型">
              <Select
                id={`${id}-kind`}
                onChange={(event) =>
                  setKind(event.target.value as AiDraftKindName)
                }
                value={kind}
              >
                {AI_DRAFT_KINDS.map((entry) => (
                  <option key={entry} value={entry}>
                    {AI_DRAFT_KIND_LABELS[entry]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <fieldset className="flex flex-wrap gap-4 text-sm">
            <legend className="text-foreground mb-2 font-medium">来源</legend>
            {(["TEXT", "IMAGE"] as const).map((entry) => (
              <label className="flex items-center gap-2" key={entry}>
                <input
                  checked={source === entry}
                  className="accent-primary"
                  name={`${id}-source`}
                  onChange={() => setSource(entry)}
                  type="radio"
                />
                {entry === "TEXT" ? "一段文字" : "一张图片（OCR）"}
              </label>
            ))}
          </fieldset>

          {source === "TEXT" ? (
            <Field id={`${id}-text`} label="内容">
              <Textarea
                id={`${id}-text`}
                maxLength={AI_DRAFT_TEXT_MAX}
                onChange={(event) => setText(event.target.value)}
                placeholder={AI_DRAFT_KIND_HINTS[kind]}
                rows={5}
                value={text}
              />
            </Field>
          ) : (
            <div className="space-y-4">
              <Field
                hint="只能用这辆车的 PNG / JPEG / WebP 图片，不超过 4 MB"
                id={`${id}-image`}
                label="图片"
              >
                <Select
                  id={`${id}-image`}
                  onChange={(event) => setAttachmentId(event.target.value)}
                  value={attachmentId}
                >
                  <option value="">请选择</option>
                  {(vehicle?.images ?? []).map((image) => (
                    <option key={image.id} value={image.id}>
                      {image.name}（{formatBusinessDateTime(image.createdAt)}）
                    </option>
                  ))}
                </Select>
              </Field>
              <label className="text-primary inline-flex cursor-pointer items-center gap-2 text-sm">
                <ImageUp aria-hidden="true" className="size-4" />
                {uploading ? "正在上传…" : "上传新图片"}
                <input
                  accept={AI_DRAFT_IMAGE_TYPES.join(",")}
                  className="sr-only"
                  disabled={uploading}
                  onChange={(event) => void upload(event.target.files?.[0])}
                  type="file"
                />
              </label>
              <Field id={`${id}-note`} label="补充说明（可选）">
                <Input
                  id={`${id}-note`}
                  maxLength={500}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="例如：这是 12 月 3 日的保养工单"
                  value={note}
                />
              </Field>
              <CheckboxField
                checked={consent}
                description="图片会原样发送给 AI 服务商，图片里的车牌、VIN、人脸等不会被遮蔽。"
                label="同意把这张图片发送给 AI 服务商"
                onChange={setConsent}
              />
            </div>
          )}

          <div className="flex justify-end">
            <Button
              disabled={
                isPending ||
                !ready ||
                (source === "TEXT"
                  ? text.trim().length < 2
                  : !attachmentId || !consent)
              }
              type="submit"
            >
              <Sparkles aria-hidden="true" className="size-4" />
              {isPending ? "正在识别…" : "生成草稿"}
            </Button>
          </div>
        </form>
      )}

      <section className="mt-8">
        <h2 className="text-foreground font-semibold">我的草稿</h2>
        {data.drafts.length === 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">还没有草稿。</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {data.drafts.map((draft) => (
              <li key={draft.id}>
                <Link
                  className="border-border bg-surface hover:border-primary block rounded-xl border p-4 shadow-sm transition-colors"
                  href={`/dashboard/ai/drafts/${draft.id}`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-foreground font-medium">
                      {AI_DRAFT_KIND_LABELS[draft.kind]}
                    </span>
                    <Badge tone={STATUS_TONES[draft.status]}>
                      {AI_DRAFT_STATUS_LABELS[draft.status]}
                    </Badge>
                    {draft.source === "IMAGE" ? <Badge>图片</Badge> : null}
                    {draft.warningCount > 0 ? (
                      <Badge tone="danger">{draft.warningCount} 条提示</Badge>
                    ) : null}
                  </div>
                  <p className="text-muted-foreground mt-1 text-sm break-words">
                    {draft.vehicleName} · {draft.summary} ·{" "}
                    {formatBusinessDateTime(draft.createdAt)}
                    {draft.createdByName ? ` · ${draft.createdByName}` : ""}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
