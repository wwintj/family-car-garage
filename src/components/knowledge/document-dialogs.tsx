"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import {
  CheckboxField,
  Field,
  TextField,
} from "@/components/forms/form-controls";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABELS,
  MAX_PASTED_TEXT_CHARS,
  PARSE_ERROR_LABELS,
  PARSE_STATUS_LABELS,
  TRUST_LEVELS,
  TRUST_LEVEL_LABELS,
  type DocumentCategoryName,
  type DocumentSummaryDto,
  type ParseStatusName,
  type TrustLevelName,
} from "@/lib/knowledge-types";

import { DialogFooter, useKnowledgeSubmit } from "./knowledge-shared";

type AttachmentOption = { id: string; originalName: string; mimeType: string };

type ParseResult = { status: ParseStatusName; error?: string } | null;

function describeParse(parse: ParseResult): string {
  if (!parse) {
    return "已保存，解析未完成，可在资料页重试";
  }

  if (parse.status === "FAILED") {
    return `已保存，但${PARSE_ERROR_LABELS[parse.error ?? ""] ?? "解析失败"}`;
  }

  return `已保存（${PARSE_STATUS_LABELS[parse.status]}）`;
}

function VersionFields({
  id,
  attachments,
  value,
  onChange,
}: {
  id: string;
  attachments: AttachmentOption[];
  value: VersionForm;
  onChange: (value: VersionForm) => void;
}) {
  const update = <K extends keyof VersionForm>(key: K, next: VersionForm[K]) =>
    onChange({ ...value, [key]: next });

  return (
    <div className="space-y-4">
      <CheckboxField
        checked={value.usePaste}
        description="适合没有文件、只想记录一段文字的资料"
        label="粘贴文字，而不是选择附件"
        onChange={(checked) => update("usePaste", checked)}
      />
      {value.usePaste ? (
        <Field
          hint={`最多 ${MAX_PASTED_TEXT_CHARS.toLocaleString("zh-CN")} 字；支持 Markdown 标题`}
          id={`${id}-text`}
          label="资料文字"
        >
          <Textarea
            id={`${id}-text`}
            maxLength={MAX_PASTED_TEXT_CHARS}
            onChange={(event) => update("text", event.target.value)}
            rows={8}
            value={value.text}
          />
        </Field>
      ) : (
        <Field
          hint="先在“附件”里上传文件（PDF 会自动提取文字）"
          id={`${id}-attachment`}
          label="附件"
        >
          <Select
            id={`${id}-attachment`}
            onChange={(event) => update("attachmentId", event.target.value)}
            value={value.attachmentId}
          >
            <option value="">请选择</option>
            {attachments.map((attachment) => (
              <option key={attachment.id} value={attachment.id}>
                {attachment.originalName}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <TextField
        hint="例如：2024 版、第 3 版"
        id={`${id}-label`}
        label="版本说明"
        maxLength={100}
        onChange={(next) => update("versionLabel", next)}
        value={value.versionLabel}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField
          id={`${id}-published`}
          label="发布日期"
          onChange={(next) => update("publishedOn", next)}
          type="date"
          value={value.publishedOn}
        />
        <TextField
          id={`${id}-retrieved`}
          label="获取日期"
          onChange={(next) => update("retrievedOn", next)}
          type="date"
          value={value.retrievedOn}
        />
        <TextField
          id={`${id}-confirmed`}
          label="核对日期"
          onChange={(next) => update("confirmedOn", next)}
          type="date"
          value={value.confirmedOn}
        />
      </div>
    </div>
  );
}

type VersionForm = {
  usePaste: boolean;
  attachmentId: string;
  text: string;
  versionLabel: string;
  publishedOn: string;
  retrievedOn: string;
  confirmedOn: string;
};

const EMPTY_VERSION: VersionForm = {
  usePaste: false,
  attachmentId: "",
  text: "",
  versionLabel: "",
  publishedOn: "",
  retrievedOn: "",
  confirmedOn: "",
};

function toVersionBody(form: VersionForm) {
  return {
    attachmentId: form.usePaste ? null : form.attachmentId || null,
    text: form.usePaste ? form.text : null,
    versionLabel: form.versionLabel || null,
    publishedOn: form.publishedOn || null,
    retrievedOn: form.retrievedOn || null,
    confirmedOn: form.confirmedOn || null,
  };
}

type MetaForm = {
  title: string;
  category: DocumentCategoryName;
  trustLevel: TrustLevelName;
  region: string;
  applicability: string;
  officialUrl: string;
  notes: string;
};

function MetaFields({
  id,
  value,
  onChange,
}: {
  id: string;
  value: MetaForm;
  onChange: (value: MetaForm) => void;
}) {
  const update = <K extends keyof MetaForm>(key: K, next: MetaForm[K]) =>
    onChange({ ...value, [key]: next });

  return (
    <div className="space-y-4">
      <TextField
        id={`${id}-title`}
        label="标题"
        maxLength={200}
        onChange={(next) => update("title", next)}
        required
        value={value.title}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-category`} label="类别">
          <Select
            id={`${id}-category`}
            onChange={(event) =>
              update("category", event.target.value as DocumentCategoryName)
            }
            value={value.category}
          >
            {DOCUMENT_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {DOCUMENT_CATEGORY_LABELS[category]}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${id}-trust`} label="可信层级">
          <Select
            id={`${id}-trust`}
            onChange={(event) =>
              update("trustLevel", event.target.value as TrustLevelName)
            }
            value={value.trustLevel}
          >
            {TRUST_LEVELS.map((level) => (
              <option key={level} value={level}>
                {TRUST_LEVEL_LABELS[level]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          hint="例如：中国大陆"
          id={`${id}-region`}
          label="地区"
          maxLength={60}
          onChange={(next) => update("region", next)}
          value={value.region}
        />
        <TextField
          hint="例如：2013–2016 款，2.0T"
          id={`${id}-applicability`}
          label="适用车型"
          maxLength={500}
          onChange={(next) => update("applicability", next)}
          value={value.applicability}
        />
      </div>
      <TextField
        hint="只显示，服务器不会访问这个链接"
        id={`${id}-url`}
        label="官方入口链接"
        maxLength={500}
        onChange={(next) => update("officialUrl", next)}
        type="url"
        value={value.officialUrl}
      />
      <Field id={`${id}-notes`} label="备注">
        <Textarea
          id={`${id}-notes`}
          maxLength={2000}
          onChange={(event) => update("notes", event.target.value)}
          rows={2}
          value={value.notes}
        />
      </Field>
    </div>
  );
}

function toMetaBody(form: MetaForm) {
  return {
    title: form.title,
    category: form.category,
    trustLevel: form.trustLevel,
    region: form.region || null,
    applicability: form.applicability || null,
    officialUrl: form.officialUrl || null,
    notes: form.notes || null,
  };
}

export function CreateDocumentDialog({
  vehicleId,
  attachments,
  open,
  onOpenChange,
}: {
  vehicleId: string;
  attachments: AttachmentOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const router = useRouter();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [meta, setMeta] = useState<MetaForm>({
    title: "",
    category: "OWNER_MANUAL",
    trustLevel: "OFFICIAL",
    region: "",
    applicability: "",
    officialUrl: "",
    notes: "",
  });
  const [version, setVersion] = useState<VersionForm>(EMPTY_VERSION);
  const formId = `${id}-document`;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit<{ documentId: string; parse: ParseResult }>(
      `/api/admin/vehicles/${encodeURIComponent(vehicleId)}/documents`,
      "POST",
      { meta: toMetaBody(meta), version: toVersionBody(version) },
      (data) => describeParse(data.parse),
      (data) => {
        onOpenChange(false);
        router.push(
          `/dashboard/vehicles/${encodeURIComponent(vehicleId)}/documents/${encodeURIComponent(data.documentId)}`,
        );
      },
    );
  }

  return (
    <Dialog
      className="max-w-2xl"
      description="资料只存私有目录，只有能看这辆车的人可以查看和检索。"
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
      title="添加资料"
    >
      <form className="space-y-6" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <MetaFields id={`${id}-meta`} onChange={setMeta} value={meta} />
        <div className="border-border border-t pt-4">
          <h3 className="text-foreground mb-3 text-sm font-semibold">
            第 1 版内容
          </h3>
          <VersionFields
            attachments={attachments}
            id={`${id}-version`}
            onChange={setVersion}
            value={version}
          />
        </div>
      </form>
    </Dialog>
  );
}

export function EditDocumentDialog({
  document,
  open,
  onOpenChange,
}: {
  document: DocumentSummaryDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [meta, setMeta] = useState<MetaForm>({
    title: document.title,
    category: document.category,
    trustLevel: document.trustLevel,
    region: document.region ?? "",
    applicability: document.applicability ?? "",
    officialUrl: document.officialUrl ?? "",
    notes: document.notes ?? "",
  });
  const formId = `${id}-edit`;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(
      `/api/admin/documents/${encodeURIComponent(document.id)}`,
      "PATCH",
      { action: "update", meta: toMetaBody(meta) },
      "资料已保存",
      () => onOpenChange(false),
    );
  }

  return (
    <Dialog
      className="max-w-2xl"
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
      title="编辑资料信息"
    >
      <form className="space-y-4" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <MetaFields id={`${id}-meta`} onChange={setMeta} value={meta} />
      </form>
    </Dialog>
  );
}

export function AddVersionDialog({
  documentId,
  attachments,
  open,
  onOpenChange,
}: {
  documentId: string;
  attachments: AttachmentOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [version, setVersion] = useState<VersionForm>(EMPTY_VERSION);
  const formId = `${id}-version`;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit<{ parse: ParseResult }>(
      `/api/admin/documents/${encodeURIComponent(documentId)}/versions`,
      "POST",
      toVersionBody(version),
      (data) => describeParse(data.parse),
      () => onOpenChange(false),
    );
  }

  return (
    <Dialog
      className="max-w-2xl"
      description="旧版本会保留，检索默认使用最新的已解析版本。"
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
      title="添加新版本"
    >
      <form className="space-y-4" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <VersionFields
          attachments={attachments}
          id={`${id}-fields`}
          onChange={setVersion}
          value={version}
        />
      </form>
    </Dialog>
  );
}
