import { retryDocumentParse } from "@/server/knowledge/document-management";
import {
  knowledgeJson,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";
import { knowledgeIdSchema } from "@/server/knowledge/knowledge-validation";

type RouteContext = { params: Promise<{ versionId: string }> };

export const POST = withKnowledgeRoute<RouteContext>(
  { adminOnly: true, failureMessage: "暂时无法解析，请稍后重试" },
  async ({ actor, context }) => {
    const versionId = knowledgeIdSchema.safeParse(
      (await context.params).versionId,
    );

    if (!versionId.success) {
      return knowledgeJson({ message: "版本不存在" }, 404);
    }

    const parse = await retryDocumentParse(actor, versionId.data);
    return knowledgeJson({ message: "解析已完成", parse }, 200);
  },
);
