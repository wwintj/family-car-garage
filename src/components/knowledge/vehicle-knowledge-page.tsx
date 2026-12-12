"use client";

import { useRef, useState } from "react";
import {
  ArrowLeft,
  Archive,
  Download,
  Eye,
  FileText,
  Plus,
  Search,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Badge } from "@/components/forms/form-controls";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast-provider";
import { formatBusinessDateTime } from "@/lib/business-time";
import {
  DOCUMENT_CATEGORY_LABELS,
  PARSE_ERROR_LABELS,
  PARSE_STATUS_LABELS,
  formatFileSize,
  type AttachmentDto,
  type VehicleKnowledgePageDto,
} from "@/lib/knowledge-types";

import { CreateDocumentDialog } from "./document-dialogs";
import {
  RuleDraftDialog,
  RuleDraftList,
  TrustBadge,
  uploadAttachmentFile,
  useKnowledgeSubmit,
} from "./knowledge-shared";

function Section({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-foreground text-lg font-semibold">{title}</h2>
          <p className="text-muted-foreground mt-1 text-sm">{description}</p>
        </div>
        {action}
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function AttachmentRow({
  attachment,
  canManage,
  onArchive,
}: {
  attachment: AttachmentDto;
  canManage: boolean;
  onArchive: (attachment: AttachmentDto) => void;
}) {
  const href = `/api/attachments/${encodeURIComponent(attachment.id)}`;

  return (
    <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-foreground truncate font-medium">
          {attachment.originalName}
        </p>
        <p className="text-muted-foreground mt-0.5 text-xs">
          {attachment.typeLabel} · {formatFileSize(attachment.sizeBytes)} ·{" "}
          {attachment.uploadedByName} 上传于{" "}
          {formatBusinessDateTime(attachment.createdAt)}
        </p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {attachment.status === "ARCHIVED" ? <Badge>已归档</Badge> : null}
          {attachment.usedByDocument ? (
            <Badge tone="primary">资料使用中</Badge>
          ) : null}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {attachment.inline ? (
          <a
            className={buttonVariants({ size: "sm", variant: "outline" })}
            href={`${href}?inline=1`}
            rel="noopener"
            target="_blank"
          >
            <Eye aria-hidden="true" className="size-4" />
            预览
          </a>
        ) : null}
        <a
          className={buttonVariants({ size: "sm", variant: "outline" })}
          href={href}
        >
          <Download aria-hidden="true" className="size-4" />
          下载
        </a>
        {canManage &&
        attachment.status === "ACTIVE" &&
        !attachment.usedByDocument ? (
          <Button
            onClick={() => onArchive(attachment)}
            size="sm"
            variant="ghost"
          >
            <Archive aria-hidden="true" className="size-4" />
            归档
          </Button>
        ) : null}
      </div>
    </li>
  );
}

export function VehicleKnowledgePage({
  data,
}: {
  data: VehicleKnowledgePageDto;
}) {
  const router = useRouter();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isDrafting, setIsDrafting] = useState(false);
  const [archiving, setArchiving] = useState<AttachmentDto | null>(null);
  const archive = useKnowledgeSubmit();
  const vehicleId = data.vehicle.id;
  const activeAttachments = data.attachments.filter(
    (attachment) => attachment.status === "ACTIVE",
  );

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) {
      return;
    }

    setIsUploading(true);
    let uploaded = 0;

    for (const file of Array.from(files)) {
      const result = await uploadAttachmentFile(vehicleId, file);

      if (result.ok) {
        uploaded += 1;
      } else {
        toast.error(`${file.name}：${result.message}`);
      }
    }

    setIsUploading(false);

    if (fileInput.current) {
      fileInput.current.value = "";
    }

    if (uploaded > 0) {
      toast.success(`已上传 ${uploaded} 个附件`);
      router.refresh();
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Link
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm"
        href={`/dashboard/vehicles/${encodeURIComponent(vehicleId)}`}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        返回车辆
      </Link>
      <header className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            资料
          </h1>
          <p className="text-muted-foreground mt-2">
            {data.vehicle.name}{" "}
            的手册、保养资料和私有附件。只有能看这辆车的人可以查看。
          </p>
        </div>
        <Link
          className={buttonVariants({ variant: "outline" })}
          href={`/dashboard/knowledge?vehicleId=${encodeURIComponent(vehicleId)}`}
        >
          <Search aria-hidden="true" className="size-4" />
          检索这辆车的资料
        </Link>
      </header>

      <Section
        action={
          data.canManage && data.vehicle.status === "ACTIVE" ? (
            <Button onClick={() => setIsCreating(true)}>
              <Plus aria-hidden="true" className="size-4" />
              添加资料
            </Button>
          ) : null
        }
        description="每份资料可以有多个版本；PDF 和文本会自动提取文字用于检索和引用。"
        title="知识库"
      >
        {data.documents.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            还没有资料。{data.canManage ? "先上传附件，再添加资料。" : ""}
          </p>
        ) : (
          <ul className="divide-border divide-y">
            {data.documents.map((document) => (
              <li className="py-3" key={document.id}>
                <Link
                  className="group flex flex-col gap-1"
                  href={`/dashboard/vehicles/${encodeURIComponent(vehicleId)}/documents/${encodeURIComponent(document.id)}`}
                >
                  <span className="text-foreground group-hover:text-primary inline-flex items-center gap-2 font-medium">
                    <FileText aria-hidden="true" className="size-4 shrink-0" />
                    {document.title}
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5 text-xs">
                    <TrustBadge level={document.trustLevel} />
                    <Badge>{DOCUMENT_CATEGORY_LABELS[document.category]}</Badge>
                    {document.isArchived ? <Badge>已归档</Badge> : null}
                    {document.latestVersion ? (
                      <span className="text-muted-foreground">
                        第 {document.latestVersion.versionNumber} 版 ·{" "}
                        {document.latestVersion.parseStatus === "FAILED"
                          ? (PARSE_ERROR_LABELS[
                              document.latestVersion.parseError ?? ""
                            ] ?? PARSE_STATUS_LABELS.FAILED)
                          : PARSE_STATUS_LABELS[
                              document.latestVersion.parseStatus
                            ]}
                        {document.latestVersion.pageCount
                          ? ` · ${document.latestVersion.pageCount} 页`
                          : ""}
                      </span>
                    ) : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        action={
          data.canUpload ? (
            <>
              <input
                accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.md,application/pdf,image/jpeg,image/png,image/webp,text/plain,text/markdown"
                className="sr-only"
                disabled={isUploading}
                id="attachment-upload"
                multiple
                onChange={(event) => void handleFiles(event.target.files)}
                ref={fileInput}
                type="file"
              />
              <Button
                disabled={isUploading}
                onClick={() => fileInput.current?.click()}
              >
                <Upload aria-hidden="true" className="size-4" />
                {isUploading ? "正在上传…" : "上传附件"}
              </Button>
            </>
          ) : null
        }
        description="PDF、JPEG、PNG、WebP 图片或 UTF-8 文本 / Markdown，单个最大 50 MB。按文件内容识别类型。"
        title="附件"
      >
        {data.attachments.length === 0 ? (
          <p className="text-muted-foreground text-sm">还没有附件。</p>
        ) : (
          <ul className="divide-border divide-y">
            {data.attachments.map((attachment) => (
              <AttachmentRow
                attachment={attachment}
                canManage={data.canManage}
                key={attachment.id}
                onArchive={setArchiving}
              />
            ))}
          </ul>
        )}
      </Section>

      <Section
        action={
          data.canManage && data.vehicle.status === "ACTIVE" ? (
            <Button onClick={() => setIsDrafting(true)} variant="outline">
              <Plus aria-hidden="true" className="size-4" />
              手工新建
            </Button>
          ) : null
        }
        description={
          data.canManage
            ? "从资料中提取的保养项目和周期，审核后在 M5 转为正式规则。也可以在资料页选择段落后用 AI 提取。"
            : "已由超级管理员确认的保养规则草稿。"
        }
        title="保养规则草稿"
      >
        <RuleDraftList
          canManage={data.canManage}
          drafts={data.ruleDrafts}
          emptyText={data.canManage ? "还没有草稿。" : "还没有已确认的规则。"}
          vehicleId={vehicleId}
        />
      </Section>

      <Section
        description="自动从官方渠道获取手册。只有确认合法、公开且可用时才会启用。"
        title="官方资料自动获取"
      >
        <ul className="space-y-2">
          {data.discovery.map((provider) => (
            <li className="text-sm" key={provider.id}>
              <span className="text-foreground font-medium">
                {provider.label}
              </span>
              <span className="text-muted-foreground">
                ：不可用。{provider.reason}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      {isCreating ? (
        <CreateDocumentDialog
          attachments={activeAttachments}
          onOpenChange={setIsCreating}
          open
          vehicleId={vehicleId}
        />
      ) : null}
      {isDrafting ? (
        <RuleDraftDialog
          draft={null}
          onOpenChange={setIsDrafting}
          open
          source={null}
          vehicleId={vehicleId}
        />
      ) : null}
      <ConfirmDialog
        confirmLabel="归档"
        description="归档后成员看不到这个附件，文件和记录会保留。"
        isPending={archive.isPending}
        onConfirm={() =>
          archiving &&
          void archive
            .submit(
              `/api/admin/attachments/${encodeURIComponent(archiving.id)}`,
              "PATCH",
              { action: "archive" },
              "附件已归档",
              () => setArchiving(null),
            )
            .then((result) => {
              if (!result.ok) {
                toast.error(result.message);
              }
            })
        }
        onOpenChange={(open) => !open && setArchiving(null)}
        open={archiving !== null}
        title={`归档“${archiving?.originalName ?? ""}”？`}
      />
    </div>
  );
}
