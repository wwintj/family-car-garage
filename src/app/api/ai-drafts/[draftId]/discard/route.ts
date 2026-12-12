import { discardAiDraft } from "@/server/copilot/ai-draft-management";
import { aiDraftIdSchema } from "@/server/copilot/copilot-validation";
import { copilotJson, withCopilotRoute } from "@/server/copilot/copilot-http";

type RouteContext = { params: Promise<{ draftId: string }> };

export const POST = withCopilotRoute<RouteContext>(
  { failureMessage: "暂时无法放弃草稿，请稍后重试" },
  async ({ actor, viewer, context }) => {
    const draftId = aiDraftIdSchema.safeParse((await context.params).draftId);
    if (!draftId.success) {
      return copilotJson({ message: "草稿不存在" }, 404);
    }
    const result = await discardAiDraft(
      { ...actor, role: viewer.role },
      draftId.data,
    );
    return copilotJson({ message: "草稿已放弃", ...result }, 200);
  },
);
