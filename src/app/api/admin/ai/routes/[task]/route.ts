import { clearAiRoute, setAiRoute } from "@/server/ai/ai-config-management";
import {
  aiJson,
  readJsonBody,
  validationFailure,
  withAiRoute,
} from "@/server/ai/ai-http";
import { aiRouteSchema, aiTaskSchema } from "@/server/ai/ai-validation";
import { getRequestContext } from "@/server/auth/request-context";

type RouteContext = { params: Promise<{ task: string }> };

export const PUT = withAiRoute<RouteContext>(
  { adminOnly: true, failureMessage: "任务路由暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const task = aiTaskSchema.safeParse((await context.params).task);

    if (!task.success) {
      return aiJson({ message: "任务不存在" }, 404);
    }

    const parsed = aiRouteSchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    await setAiRoute(
      { ...actor, ...getRequestContext(request) },
      task.data,
      parsed.data,
    );

    return aiJson({ message: "任务路由已保存" }, 200);
  },
);

export const DELETE = withAiRoute<RouteContext>(
  { adminOnly: true, failureMessage: "任务路由暂时无法清除，请稍后重试" },
  async ({ request, actor, context }) => {
    const task = aiTaskSchema.safeParse((await context.params).task);

    if (!task.success) {
      return aiJson({ message: "任务不存在" }, 404);
    }

    await clearAiRoute({ ...actor, ...getRequestContext(request) }, task.data);

    return aiJson({ message: "任务路由已清除" }, 200);
  },
);
