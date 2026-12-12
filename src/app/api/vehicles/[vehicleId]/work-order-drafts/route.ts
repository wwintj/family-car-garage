import { createWorkOrderDraft } from "@/server/work-orders/work-order-management";
import {
  readJsonBody,
  validationFailure,
  withWorkOrderRoute,
  workOrderJson,
} from "@/server/work-orders/work-order-http";
import {
  createDraftSchema,
  workOrderIdSchema,
} from "@/server/work-orders/work-order-validation";

type RouteContext = { params: Promise<{ vehicleId: string }> };

export const POST = withWorkOrderRoute<RouteContext>(
  { adminOnly: false, failureMessage: "暂时无法新建工单，请稍后重试" },
  async ({ request, actor, context }) => {
    const vehicleId = workOrderIdSchema.safeParse(
      (await context.params).vehicleId,
    );
    if (!vehicleId.success) {
      return workOrderJson({ message: "车辆不存在" }, 404);
    }

    const parsed = createDraftSchema.safeParse(
      (await readJsonBody(request)) ?? {},
    );
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await createWorkOrderDraft(
      actor,
      vehicleId.data,
      parsed.data.payload,
    );
    return workOrderJson({ message: "已新建工单草稿", ...result }, 201);
  },
);
