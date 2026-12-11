import {
  deleteAiProvider,
  updateAiProvider,
} from "@/server/ai/ai-config-management";
import {
  aiJson,
  readJsonBody,
  validationFailure,
  withAiRoute,
} from "@/server/ai/ai-http";
import { aiIdSchema, updateAiProviderSchema } from "@/server/ai/ai-validation";
import { getRequestContext } from "@/server/auth/request-context";

type RouteContext = { params: Promise<{ providerId: string }> };

export const PATCH = withAiRoute<RouteContext>(
  { adminOnly: true, failureMessage: "服务商暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const providerId = aiIdSchema.safeParse((await context.params).providerId);

    if (!providerId.success) {
      return aiJson({ message: "服务商不存在" }, 404);
    }

    const parsed = updateAiProviderSchema.safeParse(
      await readJsonBody(request),
    );

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await updateAiProvider(
      { ...actor, ...getRequestContext(request) },
      providerId.data,
      parsed.data,
    );

    return aiJson({ message: "服务商已保存", ...result }, 200);
  },
);

export const DELETE = withAiRoute<RouteContext>(
  { adminOnly: true, failureMessage: "服务商暂时无法删除，请稍后重试" },
  async ({ request, actor, context }) => {
    const providerId = aiIdSchema.safeParse((await context.params).providerId);

    if (!providerId.success) {
      return aiJson({ message: "服务商不存在" }, 404);
    }

    await deleteAiProvider(
      { ...actor, ...getRequestContext(request) },
      providerId.data,
    );

    return aiJson({ message: "服务商已删除" }, 200);
  },
);
