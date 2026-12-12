"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeft,
  Archive,
  ArchiveRestore,
  Download,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/forms/form-controls";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useToast } from "@/components/ui/toast-provider";
import { formatBusinessDateTime } from "@/lib/business-time";
import {
  DOCUMENT_CATEGORY_LABELS,
  MAX_AI_EXTRACTION_CHARS,
  MAX_AI_EXTRACTION_CHUNKS,
  PARSE_ERROR_LABELS,
  PARSE_STATUS_LABELS,
  type DocumentPageDto,
  type DocumentVersionDto,
} from "@/lib/knowledge-types";

import { AddVersionDialog, EditDocumentDialog } from "./document-dialogs";
import {
  RuleDraftDialog,
  RuleDraftList,
  TrustBadge,
  useKnowledgeSubmit,
} from "./knowledge-shared";

function parseLabel(version: DocumentVersionDto) {
  if (version.parseStatus === "FAILED") {
    return (
      PARSE_ERROR_LABELS[version.parseError ?? ""] ?? PARSE_STATUS_LABELS.FAILED
    );
  }

  return PARSE_STATUS_LABELS[version.parseStatus];
}

type ExtractResult = {
  createdIds: string[];
  dropped: number;
  model: { providerName: string; modelLabel: string; usedFallback: boolean };
  cost: string | null;
  costStatus: string;
  currency: string | null;
};

export function DocumentDetailPage({
  data,
  highlightChunkId,
}: {
  data: DocumentPageDto;
  highlightChunkId: string | null;
}) {
  const toast = useToast();
  const { document, vehicle, canManage } = data;
  const [isEditing, setIsEditing] = useState(false);
  const [isAddingVersion, setIsAddingVersion] = useState(false);
  const [isDrafting, setIsDrafting] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [confirmExtract, setConfirmExtract] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [extractNote, setExtractNote] = useState<string | null>(null);
  const action = useKnowledgeSubmit();
  const selectedChars = useMemo(
    () =>
      data.chunks
        .filter((chunk) => selected.includes(chunk.id))
        .reduce((sum, chunk) => sum + chunk.text.length, 0),
    [data.chunks, selected],
  );
  const tooMuch =
    selected.length > MAX_AI_EXTRACTION_CHUNKS ||
    selectedChars > MAX_AI_EXTRACTION_CHARS;
  const canEdit = canManage && !document.isArchived;

  function toggle(chunkId: string) {
    setSelected((current) =>
      current.includes(chunkId)
        ? current.filter((id) => id !== chunkId)
        : [...current, chunkId],
    );
  }

  function runAction(url: string, body: unknown, success: string) {
    void action
      .submit(url, url.endsWith("/parse") ? "POST" : "PATCH", body, success)
      .then((result) => {
        if (!result.ok) {
          toast.error(result.message);
        }
      });
  }

  function extract() {
    if (!data.chunksVersion) {
      return;
    }

    setExtractNote(null);
    void action
      .submit<ExtractResult>(
        `/api/admin/document-versions/${encodeURIComponent(data.chunksVersion.id)}/extract`,
        "POST",
        { chunkIds: selected },
        (result) => `AI 生成了 ${result.createdIds.length} 条待审核草稿`,
        (result) => {
          setConfirmExtract(false);
          setSelected([]);
          setExtractNote(
            `模型 ${result.model.providerName} / ${result.model.modelLabel}${result.model.usedFallback ? "（备用模型）" : ""}` +
              (result.dropped > 0
                ? `；${result.dropped} 条结果不符合要求已丢弃`
                : "") +
              (result.cost
                ? `；估算费用 ${result.cost} ${result.currency ?? ""}`
                : ""),
          );
        },
      )
      .then((result) => {
        if (!result.ok) {
          setConfirmExtract(false);
          toast.error(result.message);
        }
      });
  }

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Link
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm"
        href={`/dashboard/vehicles/${encodeURIComponent(vehicle.id)}/documents`}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {vehicle.name} 的资料
      </Link>
      <header className="mt-4">
        <h1 className="text-foreground text-2xl font-semibold tracking-tight break-words sm:text-3xl">
          {document.title}
        </h1>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <TrustBadge level={document.trustLevel} />
          <Badge>{DOCUMENT_CATEGORY_LABELS[document.category]}</Badge>
          {document.isArchived ? <Badge tone="danger">已归档</Badge> : null}
        </div>
        <dl className="text-muted-foreground mt-3 space-y-1 text-sm">
          {document.region ? <div>地区：{document.region}</div> : null}
          {document.applicability ? (
            <div>适用：{document.applicability}</div>
          ) : null}
          {document.officialUrl ? (
            <div className="break-all">
              官方入口：
              <a
                className="text-primary hover:underline"
                href={document.officialUrl}
                rel="noopener noreferrer nofollow"
                target="_blank"
              >
                {document.officialUrl}
              </a>
            </div>
          ) : null}
          {document.notes ? (
            <div className="whitespace-pre-wrap">备注：{document.notes}</div>
          ) : null}
        </dl>
        {canManage ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {canEdit ? (
              <>
                <Button
                  onClick={() => setIsEditing(true)}
                  size="sm"
                  variant="outline"
                >
                  <Pencil aria-hidden="true" className="size-4" />
                  编辑信息
                </Button>
                <Button
                  onClick={() => setIsAddingVersion(true)}
                  size="sm"
                  variant="outline"
                >
                  <Plus aria-hidden="true" className="size-4" />
                  添加新版本
                </Button>
                <Button
                  onClick={() => setConfirmArchive(true)}
                  size="sm"
                  variant="ghost"
                >
                  <Archive aria-hidden="true" className="size-4" />
                  归档
                </Button>
              </>
            ) : (
              <Button
                disabled={action.isPending}
                onClick={() =>
                  runAction(
                    `/api/admin/documents/${encodeURIComponent(document.id)}`,
                    { action: "restore" },
                    "资料已恢复",
                  )
                }
                size="sm"
                variant="outline"
              >
                <ArchiveRestore aria-hidden="true" className="size-4" />
                恢复
              </Button>
            )}
          </div>
        ) : null}
      </header>

      <section className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-7">
        <h2 className="text-foreground text-lg font-semibold">版本</h2>
        <ul className="divide-border mt-4 divide-y">
          {data.versions.map((version) => (
            <li
              className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              key={version.id}
            >
              <div className="min-w-0 text-sm">
                <p className="text-foreground font-medium">
                  第 {version.versionNumber} 版
                  {version.versionLabel ? `（${version.versionLabel}）` : ""}
                </p>
                <p className="text-muted-foreground mt-0.5 break-words">
                  {version.attachmentName} · {parseLabel(version)}
                  {version.pageCount ? ` · ${version.pageCount} 页` : ""}
                  {version.parseStatus === "PARSED"
                    ? ` · ${version.chunkCount} 段`
                    : ""}
                </p>
                <p className="text-muted-foreground mt-0.5 text-xs">
                  {[
                    version.publishedOn ? `发布 ${version.publishedOn}` : null,
                    version.retrievedOn ? `获取 ${version.retrievedOn}` : null,
                    version.confirmedOn ? `核对 ${version.confirmedOn}` : null,
                    `${version.createdByName} 添加于 ${formatBusinessDateTime(version.createdAt)}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <a
                  className={buttonVariants({ size: "sm", variant: "outline" })}
                  href={`/api/attachments/${encodeURIComponent(version.attachmentId)}`}
                >
                  <Download aria-hidden="true" className="size-4" />
                  原文件
                </a>
                {canEdit &&
                (version.parseStatus === "FAILED" ||
                  version.parseStatus === "PENDING") ? (
                  <Button
                    disabled={action.isPending}
                    onClick={() =>
                      runAction(
                        `/api/admin/document-versions/${encodeURIComponent(version.id)}/parse`,
                        {},
                        "解析已完成",
                      )
                    }
                    size="sm"
                    variant="outline"
                  >
                    <RefreshCw aria-hidden="true" className="size-4" />
                    重新解析
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-7">
        <h2 className="text-foreground text-lg font-semibold">保养规则草稿</h2>
        <div className="mt-4">
          <RuleDraftList
            canManage={canManage}
            drafts={data.ruleDrafts}
            emptyText={
              canManage
                ? "还没有从这份资料提取的草稿。"
                : "还没有已确认的规则。"
            }
            vehicleId={vehicle.id}
          />
        </div>
      </section>

      <section className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-foreground text-lg font-semibold">
              正文
              {data.chunksVersion
                ? `（第 ${data.chunksVersion.versionNumber} 版）`
                : ""}
            </h2>
            <p className="text-muted-foreground mt-1 text-sm">
              {canEdit
                ? `勾选段落后可以用 AI 提取保养规则，或手工新建草稿并引用这些段落（AI 一次最多 ${MAX_AI_EXTRACTION_CHUNKS} 段、${MAX_AI_EXTRACTION_CHARS.toLocaleString("zh-CN")} 字）。`
                : "从资料中提取的文字，按页显示。"}
            </p>
          </div>
        </div>
        {canEdit && data.chunks.length > 0 ? (
          <div className="bg-surface-soft sticky top-2 z-10 mt-4 flex flex-col gap-3 rounded-lg p-3 sm:flex-row sm:items-center sm:justify-between">
            <span
              className={
                tooMuch
                  ? "text-danger text-sm"
                  : "text-muted-foreground text-sm"
              }
            >
              已选 {selected.length} 段，{selectedChars.toLocaleString("zh-CN")}{" "}
              字
            </span>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={selected.length === 0}
                onClick={() => setSelected([])}
                size="sm"
                variant="ghost"
              >
                清除
              </Button>
              <Button
                disabled={selected.length === 0}
                onClick={() => setIsDrafting(true)}
                size="sm"
                variant="outline"
              >
                <Plus aria-hidden="true" className="size-4" />
                手工草稿
              </Button>
              <Button
                disabled={selected.length === 0 || tooMuch || action.isPending}
                onClick={() => setConfirmExtract(true)}
                size="sm"
              >
                <Sparkles aria-hidden="true" className="size-4" />
                AI 提取
              </Button>
            </div>
          </div>
        ) : null}
        {extractNote ? (
          <div className="mt-3">
            <InlineAlert message={extractNote} variant="success" />
          </div>
        ) : null}
        {data.chunks.length === 0 ? (
          <p className="text-muted-foreground mt-4 text-sm">
            还没有可显示的文字。图片资料不会提取文字。
          </p>
        ) : (
          <ol className="mt-4 space-y-3">
            {data.chunks.map((chunk, index) => {
              const showPage =
                index === 0 ||
                chunk.pageNumber !== data.chunks[index - 1]?.pageNumber;
              const checked = selected.includes(chunk.id);

              return (
                <li id={`chunk-${chunk.id}`} key={chunk.id}>
                  {showPage && chunk.pageNumber !== null ? (
                    <p className="text-muted-foreground mb-2 text-xs font-medium">
                      第 {chunk.pageNumber} 页
                    </p>
                  ) : null}
                  <div
                    className={`rounded-lg border p-3 text-sm ${
                      chunk.id === highlightChunkId
                        ? "border-primary bg-primary-soft"
                        : checked
                          ? "border-primary"
                          : "border-border"
                    }`}
                  >
                    {chunk.sectionTitle ? (
                      <p className="text-foreground mb-1 font-medium break-words">
                        {chunk.sectionTitle}
                      </p>
                    ) : null}
                    <div className="flex gap-3">
                      {canEdit ? (
                        <input
                          aria-label={`选择第 ${chunk.ordinal + 1} 段`}
                          checked={checked}
                          className="accent-primary mt-1 size-4 shrink-0"
                          onChange={() => toggle(chunk.id)}
                          type="checkbox"
                        />
                      ) : null}
                      <p className="text-foreground min-w-0 break-words whitespace-pre-wrap">
                        {chunk.text}
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {isEditing ? (
        <EditDocumentDialog
          document={document}
          onOpenChange={setIsEditing}
          open
        />
      ) : null}
      {isAddingVersion ? (
        <AddVersionDialog
          attachments={data.activeAttachments}
          documentId={document.id}
          onOpenChange={setIsAddingVersion}
          open
        />
      ) : null}
      {isDrafting && data.chunksVersion ? (
        <RuleDraftDialog
          draft={null}
          onOpenChange={(open) => {
            setIsDrafting(open);
            if (!open) {
              setSelected([]);
            }
          }}
          open
          source={{
            documentVersionId: data.chunksVersion.id,
            chunkIds: selected,
          }}
          vehicleId={vehicle.id}
        />
      ) : null}
      <ConfirmDialog
        confirmLabel="归档"
        description="归档后成员看不到这份资料，也不会出现在检索结果中。可以恢复。"
        isPending={action.isPending}
        onConfirm={() => {
          setConfirmArchive(false);
          runAction(
            `/api/admin/documents/${encodeURIComponent(document.id)}`,
            { action: "archive" },
            "资料已归档",
          );
        }}
        onOpenChange={setConfirmArchive}
        open={confirmArchive}
        title={`归档“${document.title}”？`}
      />
      <ConfirmDialog
        confirmLabel={action.isPending ? "正在提取…" : "发送给 AI"}
        description={`将把所选 ${selected.length} 段文字（${selectedChars.toLocaleString("zh-CN")} 字）发送给“资料提取”任务配置的模型。结果只会生成待审核草稿，计入 AI 用量。`}
        isPending={action.isPending}
        onConfirm={extract}
        onOpenChange={setConfirmExtract}
        open={confirmExtract}
        title="用 AI 提取保养规则？"
      />
    </div>
  );
}
