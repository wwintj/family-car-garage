import { updateDocument } from "@/server/knowledge/document-management";
import {
  knowledgeJson,
  readJsonBody,
  validationFailure,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";
import {
  knowledgeIdSchema,
  updateDocumentSchema,
} from "@/server/knowledge/knowledge-validation";

type RouteContext = { params: Promise<{ documentId: string }> };

export const PATCH = withKnowledgeRoute<RouteContext>(
  { adminOnly: true, failureMessage: "资料暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const documentId = knowledgeIdSchema.safeParse(
      (await context.params).documentId,
    );

    if (!documentId.success) {
      return knowledgeJson({ message: "资料不存在" }, 404);
    }

    const parsed = updateDocumentSchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    await updateDocument(actor, documentId.data, parsed.data);
    return knowledgeJson({ message: "资料已保存" }, 200);
  },
);
