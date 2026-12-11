import { createAiProvider } from "@/server/ai/ai-config-management";
import {
  aiJson,
  readJsonBody,
  validationFailure,
  withAiRoute,
} from "@/server/ai/ai-http";
import { createAiProviderSchema } from "@/server/ai/ai-validation";
import { getRequestContext } from "@/server/auth/request-context";

export const POST = withAiRoute(
  { adminOnly: true, failureMessage: "服务商暂时无法保存，请稍后重试" },
  async ({ request, actor }) => {
    const parsed = createAiProviderSchema.safeParse(
      await readJsonBody(request),
    );

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const provider = await createAiProvider(
      { ...actor, ...getRequestContext(request) },
      parsed.data,
    );

    return aiJson({ message: "服务商已添加", providerId: provider.id }, 201);
  },
);
