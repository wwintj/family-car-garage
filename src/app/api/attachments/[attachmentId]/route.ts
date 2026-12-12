import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";

import { ATTACHMENT_TYPES, isAttachmentMimeType } from "@/lib/knowledge-types";
import { storagePathFor } from "@/server/knowledge/attachment-files";
import {
  getStorageDirs,
  recordAttachmentDownload,
} from "@/server/knowledge/attachment-management";
import {
  contentDisposition,
  knowledgeJson,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";
import { getAttachmentForDownload } from "@/server/knowledge/knowledge-queries";
import { knowledgeIdSchema } from "@/server/knowledge/knowledge-validation";

type RouteContext = { params: Promise<{ attachmentId: string }> };

/** Authorised download / preview. Never cached, never sniffed, sandboxed. */
export const GET = withKnowledgeRoute<RouteContext>(
  {
    adminOnly: false,
    failureMessage: "附件暂时无法下载，请稍后重试",
    readOnly: true,
  },
  async ({ request, actor, viewer, context }) => {
    const attachmentId = knowledgeIdSchema.safeParse(
      (await context.params).attachmentId,
    );
    const attachment = attachmentId.success
      ? await getAttachmentForDownload(viewer, attachmentId.data)
      : null;

    if (!attachment) {
      return knowledgeJson({ message: "附件不存在" }, 404);
    }

    const filePath = storagePathFor(
      getStorageDirs().privateDir,
      attachment.storageKey,
    );
    const info = await stat(filePath).catch(() => null);

    if (!info?.isFile()) {
      return knowledgeJson({ message: "附件文件缺失，请联系超级管理员" }, 404);
    }

    const allowInline =
      isAttachmentMimeType(attachment.mimeType) &&
      ATTACHMENT_TYPES[attachment.mimeType].inline;
    const inline =
      allowInline && request.nextUrl.searchParams.get("inline") === "1";
    const contentType = attachment.mimeType.startsWith("text/")
      ? "text/plain; charset=utf-8"
      : attachment.mimeType;

    await recordAttachmentDownload(actor, attachment, inline);

    return new Response(
      Readable.toWeb(createReadStream(filePath)) as ReadableStream<Uint8Array>,
      {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Content-Length": String(info.size),
          "Content-Disposition": contentDisposition(
            inline ? "inline" : "attachment",
            attachment.originalName,
          ),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy":
            "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
          "Cross-Origin-Resource-Policy": "same-origin",
          "Referrer-Policy": "no-referrer",
        },
      },
    );
  },
);
