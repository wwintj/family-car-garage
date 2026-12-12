import { createDocument } from "@/server/knowledge/document-management";
import {
  knowledgeJson,
  readJsonBody,
  validationFailure,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";
import {
  createDocumentSchema,
  knowledgeIdSchema,
} from "@/server/knowledge/knowledge-validation";

type RouteContext = { params: Promise<{ vehicleId: string }> };

export const POST = withKnowledgeRoute<RouteContext>(
  { adminOnly: true, failureMessage: "资料暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const vehicleId = knowledgeIdSchema.safeParse(
      (await context.params).vehicleId,
    );

    if (!vehicleId.success) {
      return knowledgeJson({ message: "车辆不存在" }, 404);
    }

    const parsed = createDocumentSchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await createDocument(actor, vehicleId.data, parsed.data);
    return knowledgeJson({ message: "资料已添加", ...result }, 201);
  },
);
