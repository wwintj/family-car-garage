import {
  knowledgeJson,
  readJsonBody,
  validationFailure,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";
import {
  createRuleDraftSchema,
  knowledgeIdSchema,
} from "@/server/knowledge/knowledge-validation";
import { createRuleDraft } from "@/server/knowledge/rule-draft-management";

type RouteContext = { params: Promise<{ vehicleId: string }> };

export const POST = withKnowledgeRoute<RouteContext>(
  { adminOnly: true, failureMessage: "草稿暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const vehicleId = knowledgeIdSchema.safeParse(
      (await context.params).vehicleId,
    );

    if (!vehicleId.success) {
      return knowledgeJson({ message: "车辆不存在" }, 404);
    }

    const parsed = createRuleDraftSchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const draft = await createRuleDraft(actor, vehicleId.data, parsed.data);
    return knowledgeJson(
      { message: "草稿已保存，待审核", ruleDraftId: draft.id },
      201,
    );
  },
);
