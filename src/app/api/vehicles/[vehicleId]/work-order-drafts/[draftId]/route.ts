import { saveWorkOrderDraft } from "@/server/work-orders/work-order-management";
import {
  readJsonBody,
  validationFailure,
  withWorkOrderRoute,
  workOrderJson,
} from "@/server/work-orders/work-order-http";
import {
  saveDraftSchema,
  workOrderIdSchema,
} from "@/server/work-orders/work-order-validation";

type RouteContext = { params: Promise<{ vehicleId: string; draftId: string }> };

export const PATCH = withWorkOrderRoute<RouteContext>(
  { adminOnly: false, failureMessage: "草稿暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const vehicleId = workOrderIdSchema.safeParse(params.vehicleId);
    const draftId = workOrderIdSchema.safeParse(params.draftId);
    if (!vehicleId.success || !draftId.success) {
      return workOrderJson({ message: "工单不存在" }, 404);
    }

    const parsed = saveDraftSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await saveWorkOrderDraft(
      actor,
      vehicleId.data,
      draftId.data,
      parsed.data,
    );
    return workOrderJson({ message: "草稿已保存", ...result }, 200);
  },
);
