import { testAiProvider } from "@/server/ai/ai-connection-test";
import { aiJson, withAiRoute } from "@/server/ai/ai-http";
import { aiIdSchema } from "@/server/ai/ai-validation";

type RouteContext = { params: Promise<{ providerId: string }> };

export const POST = withAiRoute<RouteContext>(
  { adminOnly: true, failureMessage: "连接测试暂时无法进行，请稍后重试" },
  async ({ actor, context }) => {
    const providerId = aiIdSchema.safeParse((await context.params).providerId);

    if (!providerId.success) {
      return aiJson({ message: "服务商不存在" }, 404);
    }

    const result = await testAiProvider(actor, providerId.data);
    return aiJson({ ...result }, 200);
  },
);
