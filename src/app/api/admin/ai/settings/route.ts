import { updateAiSettings } from "@/server/ai/ai-config-management";
import {
  aiJson,
  readJsonBody,
  validationFailure,
  withAiRoute,
} from "@/server/ai/ai-http";
import { aiSettingsSchema } from "@/server/ai/ai-validation";
import { getRequestContext } from "@/server/auth/request-context";

export const PATCH = withAiRoute(
  { adminOnly: true, failureMessage: "AI 设置暂时无法保存，请稍后重试" },
  async ({ request, actor }) => {
    const parsed = aiSettingsSchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await updateAiSettings(
      { ...actor, ...getRequestContext(request) },
      parsed.data,
    );

    return aiJson({ message: "AI 设置已保存", ...result }, 200);
  },
);
