import { submitWorkOrderDraft } from "@/server/work-orders/work-order-management";
import {
  readJsonBody,
  validationFailure,
  withWorkOrderRoute,
  workOrderJson,
} from "@/server/work-orders/work-order-http";
import {
  submitDraftSchema,
  workOrderIdSchema,
} from "@/server/work-orders/work-order-validation";

type RouteContext = { params: Promise<{ vehicleId: string; draftId: string }> };

export const POST = withWorkOrderRoute<RouteContext>(
  { adminOnly: false, failureMessage: "工单暂时无法提交，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const vehicleId = workOrderIdSchema.safeParse(params.vehicleId);
    const draftId = workOrderIdSchema.safeParse(params.draftId);
    if (!vehicleId.success || !draftId.success) {
      return workOrderJson({ message: "工单不存在" }, 404);
    }

    const parsed = submitDraftSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await submitWorkOrderDraft(
      actor,
      vehicleId.data,
      draftId.data,
      parsed.data,
    );
    return workOrderJson(
      {
        message: result.replayed ? "这份工单已经提交过" : "工单已提交",
        ...result,
      },
      result.replayed ? 200 : 201,
    );
  },
);
