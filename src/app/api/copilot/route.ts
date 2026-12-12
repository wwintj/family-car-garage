import { askCopilot } from "@/server/copilot/copilot";
import {
  copilotJson,
  readJsonBody,
  validationFailure,
  withCopilotRoute,
} from "@/server/copilot/copilot-http";
import { copilotAskSchema } from "@/server/copilot/copilot-validation";

export const POST = withCopilotRoute(
  { failureMessage: "Copilot 暂时不可用，请稍后重试" },
  async ({ request, actor, viewer }) => {
    const parsed = copilotAskSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }
    const result = await askCopilot(actor, viewer, parsed.data);
    return copilotJson({ ...result }, 200);
  },
);
