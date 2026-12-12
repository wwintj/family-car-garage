import { z } from "zod";

import { archiveAttachment } from "@/server/knowledge/attachment-management";
import {
  knowledgeJson,
  readJsonBody,
  validationFailure,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";
import { knowledgeIdSchema } from "@/server/knowledge/knowledge-validation";

type RouteContext = { params: Promise<{ attachmentId: string }> };

const bodySchema = z.object({ action: z.literal("archive") });

export const PATCH = withKnowledgeRoute<RouteContext>(
  { adminOnly: true, failureMessage: "附件暂时无法归档，请稍后重试" },
  async ({ request, actor, context }) => {
    const attachmentId = knowledgeIdSchema.safeParse(
      (await context.params).attachmentId,
    );

    if (!attachmentId.success) {
      return knowledgeJson({ message: "附件不存在" }, 404);
    }

    const parsed = bodySchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    await archiveAttachment(actor, attachmentId.data);
    return knowledgeJson({ message: "附件已归档" }, 200);
  },
);
