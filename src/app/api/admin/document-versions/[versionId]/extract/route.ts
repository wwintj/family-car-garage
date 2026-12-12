import { extractRuleDraftsWithAi } from "@/server/knowledge/rule-draft-management";
import {
  knowledgeJson,
  readJsonBody,
  validationFailure,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";
import {
  aiExtractionRequestSchema,
  knowledgeIdSchema,
} from "@/server/knowledge/knowledge-validation";

type RouteContext = { params: Promise<{ versionId: string }> };

export const POST = withKnowledgeRoute<RouteContext>(
  { adminOnly: true, failureMessage: "AI 提取暂时不可用，请稍后重试" },
  async ({ request, actor, context }) => {
    const versionId = knowledgeIdSchema.safeParse(
      (await context.params).versionId,
    );

    if (!versionId.success) {
      return knowledgeJson({ message: "版本不存在" }, 404);
    }

    const parsed = aiExtractionRequestSchema.safeParse(
      await readJsonBody(request),
    );

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await extractRuleDraftsWithAi(
      actor,
      versionId.data,
      parsed.data.chunkIds,
    );
    return knowledgeJson(
      { message: "AI 提取完成，草稿待审核", ...result },
      200,
    );
  },
);
