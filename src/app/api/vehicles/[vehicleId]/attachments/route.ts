import { Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";

import { uploadAttachment } from "@/server/knowledge/attachment-management";
import {
  knowledgeJson,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";
import { knowledgeIdSchema } from "@/server/knowledge/knowledge-validation";

type RouteContext = { params: Promise<{ vehicleId: string }> };

/**
 * Raw upload: the request body is the file itself (streamed to disk, never
 * buffered whole). The display name travels in the `name` query parameter.
 */
export const POST = withKnowledgeRoute<RouteContext>(
  { adminOnly: false, failureMessage: "附件暂时无法上传，请稍后重试" },
  async ({ request, actor, context }) => {
    const vehicleId = knowledgeIdSchema.safeParse(
      (await context.params).vehicleId,
    );

    if (!vehicleId.success) {
      return knowledgeJson({ message: "车辆不存在" }, 404);
    }

    if (!request.body) {
      return knowledgeJson({ message: "文件是空的" }, 400);
    }

    const name = request.nextUrl.searchParams.get("name") ?? "";
    const uploaded = await uploadAttachment(actor, vehicleId.data, {
      fileName: name,
      body: Readable.fromWeb(request.body as NodeReadableStream<Uint8Array>),
    });

    return knowledgeJson(
      { message: "附件已上传", attachmentId: uploaded.id },
      201,
    );
  },
);
