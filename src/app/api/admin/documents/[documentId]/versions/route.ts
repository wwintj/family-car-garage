import { addDocumentVersion } from "@/server/knowledge/document-management";
import {
  knowledgeJson,
  readJsonBody,
  validationFailure,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";
import {
  documentVersionSchema,
  knowledgeIdSchema,
} from "@/server/knowledge/knowledge-validation";

type RouteContext = { params: Promise<{ documentId: string }> };

export const POST = withKnowledgeRoute<RouteContext>(
  { adminOnly: true, failureMessage: "新版本暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const documentId = knowledgeIdSchema.safeParse(
      (await context.params).documentId,
    );

    if (!documentId.success) {
      return knowledgeJson({ message: "资料不存在" }, 404);
    }

    const parsed = documentVersionSchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await addDocumentVersion(
      actor,
      documentId.data,
      parsed.data,
    );
    return knowledgeJson({ message: "新版本已添加", ...result }, 201);
  },
);
