import {
  knowledgeJson,
  readJsonBody,
  validationFailure,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";
import {
  knowledgeIdSchema,
  updateRuleDraftSchema,
} from "@/server/knowledge/knowledge-validation";
import { updateRuleDraft } from "@/server/knowledge/rule-draft-management";

type RouteContext = { params: Promise<{ draftId: string }> };

export const PATCH = withKnowledgeRoute<RouteContext>(
  { adminOnly: true, failureMessage: "草稿暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const draftId = knowledgeIdSchema.safeParse((await context.params).draftId);

    if (!draftId.success) {
      return knowledgeJson({ message: "草稿不存在" }, 404);
    }

    const parsed = updateRuleDraftSchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    await updateRuleDraft(actor, draftId.data, parsed.data);
    return knowledgeJson(
      {
        message:
          parsed.data.action === "review" ? "审核结果已保存" : "草稿已保存",
      },
      200,
    );
  },
);
