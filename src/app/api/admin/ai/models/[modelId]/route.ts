import { deleteAiModel, updateAiModel } from "@/server/ai/ai-config-management";
import {
  aiJson,
  readJsonBody,
  validationFailure,
  withAiRoute,
} from "@/server/ai/ai-http";
import { aiIdSchema, aiModelSchema } from "@/server/ai/ai-validation";
import { getRequestContext } from "@/server/auth/request-context";

type RouteContext = { params: Promise<{ modelId: string }> };

export const PATCH = withAiRoute<RouteContext>(
  { adminOnly: true, failureMessage: "模型暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const modelId = aiIdSchema.safeParse((await context.params).modelId);

    if (!modelId.success) {
      return aiJson({ message: "模型不存在" }, 404);
    }

    const parsed = aiModelSchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await updateAiModel(
      { ...actor, ...getRequestContext(request) },
      modelId.data,
      parsed.data,
    );

    return aiJson({ message: "模型已保存", ...result }, 200);
  },
);

export const DELETE = withAiRoute<RouteContext>(
  { adminOnly: true, failureMessage: "模型暂时无法删除，请稍后重试" },
  async ({ request, actor, context }) => {
    const modelId = aiIdSchema.safeParse((await context.params).modelId);

    if (!modelId.success) {
      return aiJson({ message: "模型不存在" }, 404);
    }

    await deleteAiModel(
      { ...actor, ...getRequestContext(request) },
      modelId.data,
    );

    return aiJson({ message: "模型已删除" }, 200);
  },
);
