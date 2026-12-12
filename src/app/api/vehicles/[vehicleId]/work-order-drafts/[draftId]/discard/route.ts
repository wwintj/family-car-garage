import { discardWorkOrderDraft } from "@/server/work-orders/work-order-management";
import {
  readJsonBody,
  validationFailure,
  withWorkOrderRoute,
  workOrderJson,
} from "@/server/work-orders/work-order-http";
import {
  discardDraftSchema,
  workOrderIdSchema,
} from "@/server/work-orders/work-order-validation";

type RouteContext = { params: Promise<{ vehicleId: string; draftId: string }> };

export const POST = withWorkOrderRoute<RouteContext>(
  { adminOnly: false, failureMessage: "暂时无法放弃草稿，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const vehicleId = workOrderIdSchema.safeParse(params.vehicleId);
    const draftId = workOrderIdSchema.safeParse(params.draftId);
    if (!vehicleId.success || !draftId.success) {
      return workOrderJson({ message: "工单不存在" }, 404);
    }

    const parsed = discardDraftSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await discardWorkOrderDraft(
      actor,
      vehicleId.data,
      draftId.data,
      parsed.data,
    );
    return workOrderJson({ message: "草稿已放弃", ...result }, 200);
  },
);
