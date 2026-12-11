import { createAiModel } from "@/server/ai/ai-config-management";
import {
  aiJson,
  readJsonBody,
  validationFailure,
  withAiRoute,
} from "@/server/ai/ai-http";
import { aiIdSchema, aiModelSchema } from "@/server/ai/ai-validation";
import { getRequestContext } from "@/server/auth/request-context";

type RouteContext = { params: Promise<{ providerId: string }> };

export const POST = withAiRoute<RouteContext>(
  { adminOnly: true, failureMessage: "模型暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const providerId = aiIdSchema.safeParse((await context.params).providerId);

    if (!providerId.success) {
      return aiJson({ message: "服务商不存在" }, 404);
    }

    const parsed = aiModelSchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const model = await createAiModel(
      { ...actor, ...getRequestContext(request) },
      providerId.data,
      parsed.data,
    );

    return aiJson({ message: "模型已添加", modelId: model.id }, 201);
  },
);
