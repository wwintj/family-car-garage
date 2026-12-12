import { createAiDraft } from "@/server/copilot/ai-draft-management";
import {
  copilotJson,
  readJsonBody,
  validationFailure,
  withCopilotRoute,
} from "@/server/copilot/copilot-http";
import { createAiDraftSchema } from "@/server/copilot/copilot-validation";

export const POST = withCopilotRoute(
  { failureMessage: "草稿暂时无法生成，请稍后重试" },
  async ({ request, actor, viewer }) => {
    const parsed = createAiDraftSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }
    const { vehicleId, ...input } = parsed.data;
    const result = await createAiDraft(
      { ...actor, role: viewer.role },
      vehicleId,
      input,
    );
    return copilotJson({ message: "草稿已生成，请核对后确认", ...result }, 201);
  },
);
