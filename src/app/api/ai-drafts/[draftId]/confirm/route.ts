import { confirmAiDraft } from "@/server/copilot/ai-draft-management";
import {
  aiDraftIdSchema,
  confirmAiDraftSchema,
} from "@/server/copilot/copilot-validation";
import {
  copilotJson,
  readJsonBody,
  validationFailure,
  withCopilotRoute,
} from "@/server/copilot/copilot-http";

type RouteContext = { params: Promise<{ draftId: string }> };

export const POST = withCopilotRoute<RouteContext>(
  { failureMessage: "暂时无法确认，请稍后重试" },
  async ({ request, actor, viewer, context }) => {
    const draftId = aiDraftIdSchema.safeParse((await context.params).draftId);
    if (!draftId.success) {
      return copilotJson({ message: "草稿不存在" }, 404);
    }
    const parsed = confirmAiDraftSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }
    const result = await confirmAiDraft(
      { ...actor, role: viewer.role },
      draftId.data,
      parsed.data,
    );
    return copilotJson({ message: "已确认并写入", ...result }, 201);
  },
);
