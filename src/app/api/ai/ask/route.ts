import { runAiChat } from "@/server/ai/ai-gateway";
import {
  aiJson,
  readJsonBody,
  validationFailure,
  withAiRoute,
} from "@/server/ai/ai-http";
import { aiAskSchema } from "@/server/ai/ai-validation";

export const POST = withAiRoute(
  { adminOnly: false, failureMessage: "AI 暂时不可用，请稍后重试" },
  async ({ request, actor }) => {
    const parsed = aiAskSchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await runAiChat(actor, parsed.data.task, parsed.data.prompt);

    return aiJson({ ...result }, 200);
  },
);
